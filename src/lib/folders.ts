import { randomBytes } from "node:crypto";
import { folderName, getConnection, mountedFolders, pendingFolders, replaceFolders, setMount, type Connection } from "./connections.ts";
import { decrypt, encrypt } from "./crypto.ts";
import { db } from "./db.ts";
import { checkNextcloud, normalizeUrl, unmount, type Admin } from "./nextcloud.ts";
import { adoptUser, cancelTransfer, getTransfer, loginOf, own, patchTransfer, type Transfer } from "./transfers.ts";
import { beginLogin, finishLogin, list, LoginRejected, revoke, whoami, type Account, type Login } from "./webdav.ts";

/** A short-lived Nextcloud login that is only used to look at the user's folders. */
type Lookup = { connection_id: string; login_token: string | null; credentials: string | null; message: string; updated_at: number };
/** The same for a connection that is still being created. */
type Draft = Account & { id: string; login_token: string | null; credentials: string | null; message: string; updated_at: number };
export type Folders = { state: "login"; message: string } | { state: "folders"; user: string; path: string; folders: string[]; missing?: boolean };

const UNKNOWN = "Nextcloud verrät nicht, wer sich angemeldet hat. Bitte noch einmal versuchen.";
const LOGIN_MS = 20 * 60_000, KEEP_MS = 60 * 60_000;
const get = (id: string) => db().prepare("SELECT * FROM lookups WHERE connection_id = ?").get(id) as unknown as Lookup | undefined;
const drop = (id: string) => db().prepare("DELETE FROM lookups WHERE connection_id = ?").run(id);
const getDraft = (id: string) => db().prepare("SELECT * FROM drafts WHERE id = ?").get(id) as unknown as Draft | undefined;
const dropDraft = (id: string) => db().prepare("DELETE FROM drafts WHERE id = ?").run(id);
const stored = (l: { credentials: string | null } | undefined): Login | null => l?.credentials ? JSON.parse(decrypt(l.credentials)) : null;

export function cleanFolder(input: string) {
  const parts = input.split("/").map((p) => p.trim()).filter(Boolean);
  if (!parts.length) throw new Error("Bitte einen Ordner auswählen oder eintragen.");
  if (parts.some((p) => p === "." || p === ".." || /[\\\x00-\x1f]/.test(p)) || parts.join("/").length > 500) throw new Error("Dieser Ordnername ist nicht möglich.");
  return `/${parts.join("/")}`;
}

export async function startLookup(c: Connection) {
  await endLookup(c);
  const { token, url } = await beginLogin(c);
  db().prepare("INSERT OR REPLACE INTO lookups (connection_id, login_token, updated_at) VALUES (?, ?, ?)").run(c.id, encrypt(token), Date.now());
  return url;
}

/** Also hands the app password back to Nextcloud. */
export async function endLookup(c: Connection) {
  const login = stored(get(c.id));
  drop(c.id);
  if (login) await revoke(c, login);
}
export async function sweepLookups() {
  for (const l of db().prepare("SELECT * FROM lookups WHERE updated_at < ?").all(Date.now() - KEEP_MS) as unknown as Lookup[]) {
    const c = getConnection(l.connection_id);
    if (c) await endLookup(c);
  }
  for (const d of db().prepare("SELECT * FROM drafts WHERE updated_at < ?").all(Date.now() - KEEP_MS) as unknown as Draft[]) await endDraft(d);
}
async function endDraft(d: Draft) {
  dropDraft(d.id);
  const login = stored(d);
  if (login) await revoke(d, login);
}

async function loginFor(c: Connection): Promise<Login | null> {
  const t = getTransfer(c.id), moving = t && loginOf(t);
  if (moving) return moving;
  const l = get(c.id);
  if (!l?.login_token) return stored(l);
  if (Date.now() - l.updated_at > LOGIN_MS) { drop(c.id); return null; }
  const token = l.login_token, login = await finishLogin(c, decrypt(token));
  // Nextcloud hands the password out once, so a second request at the same time finds it stored
  if (!login) return stored(get(c.id));
  const id = await whoami(c, login), refused = id ? adoptUser(c, id) : UNKNOWN;
  const kept = db().prepare("UPDATE lookups SET login_token = NULL, credentials = ?, message = ?, updated_at = ? WHERE connection_id = ? AND login_token = ?")
    .run(refused ? null : encrypt(JSON.stringify(login)), refused, Date.now(), c.id, token).changes;
  if (!refused && kept) return login;
  await revoke(c, login);
  return null;
}

export async function browse(c: Connection, path: string): Promise<Folders> {
  const login = await loginFor(c);
  c = getConnection(c.id) ?? c; // The login may have brought another account
  if (!login) return { state: "login", message: get(c.id)?.message ?? "" };
  try { return await listFolders(c, login, path, mountedFolders(c).map((f) => f.path.slice(1))); }
  catch (e) {
    if (!(e instanceof LoginRejected)) throw e;
    drop(c.id);
    return { state: "login", message: e.message };
  }
}
async function listFolders(c: Account, login: Login, path: string, mounted: string[]): Promise<Folders> {
  const clean = path.split("/").some(Boolean) ? cleanFolder(path).slice(1) : "";
  const entries = await list(c, login, clean);
  // Shared and external folders do not belong to the user, encrypted ones cannot be read
  const folders = (entries ?? []).filter((e) => e.dir && (!e.foreign || mounted.includes(e.path)) && !e.encrypted).map((e) => e.path).sort((a, b) => a.localeCompare(b, "de", { numeric: true }));
  return { state: "folders", user: c.nextcloud_user, path: clean, folders, ...(entries ? {} : { missing: true }) };
}

async function draftLogin(d: Draft): Promise<Login | null> {
  if (!d.login_token) return stored(d);
  if (Date.now() - d.updated_at > LOGIN_MS) { db().prepare("UPDATE drafts SET login_token = NULL WHERE id = ?").run(d.id); return null; }
  const login = await finishLogin(d, decrypt(d.login_token));
  if (!login) return stored(getDraft(d.id)); // As above, a second request may have been faster
  const user = await whoami(d, login);
  const kept = db().prepare("UPDATE drafts SET login_token = NULL, credentials = ?, nextcloud_user = ?, message = ?, updated_at = ? WHERE id = ? AND login_token = ?")
    .run(user ? encrypt(JSON.stringify(login)) : null, user, user ? "" : UNKNOWN, Date.now(), d.id, d.login_token).changes;
  if (user && kept) return login;
  await revoke(d, login);
  return null;
}

/** Looks at the folders before the connection exists. Starts over if the draft expired or belongs to another address. */
export async function browseDraft(id: string, address: string, path: string): Promise<Folders & { draft: string }> {
  const url = normalizeUrl(address);
  let d = getDraft(id);
  if (d?.nextcloud_url !== url) {
    await checkNextcloud(url);
    if (d) await endDraft(d);
    id = randomBytes(16).toString("hex");
    db().prepare("INSERT INTO drafts (id, nextcloud_url, updated_at) VALUES (?, ?, ?)").run(id, url, Date.now());
    d = getDraft(id)!;
  }
  const login = await draftLogin(d);
  d = getDraft(id) ?? d;
  if (!login) return { draft: id, state: "login", message: d.message };
  try { return { draft: id, ...await listFolders(d, login, path, []) }; }
  catch (e) {
    if (!(e instanceof LoginRejected)) throw e;
    db().prepare("UPDATE drafts SET credentials = NULL WHERE id = ?").run(id);
    return { draft: id, state: "login", message: e.message };
  }
}
export async function startDraftLogin(id: string) {
  const d = getDraft(id);
  if (!d) throw new Error("The draft has expired.");
  const { token, url } = await beginLogin(d), old = stored(d);
  db().prepare("UPDATE drafts SET login_token = ?, credentials = NULL, nextcloud_user = '', message = '', updated_at = ? WHERE id = ?").run(encrypt(token), Date.now(), id);
  if (old) await revoke(d, old);
  return url;
}

/** Folders for a new connection. A login from the draft only counts for the account it belongs to. */
export async function checkNewFolders(account: Account, draft: string, wanted: string[]) {
  const paths = reduceFolders(wanted), d = getDraft(draft);
  checkCount(paths);
  const login = d && d.nextcloud_url === account.nextcloud_url && d.nextcloud_user === account.nextcloud_user ? stored(d) : null;
  for (const p of paths) await checkParent(account, [], login, p);
  return paths;
}
/** Hands the login over to the new connection, so nobody has to log in again for the transfer. */
export async function adoptDraft(c: Connection, draft: string) {
  const d = getDraft(draft);
  if (!d) return;
  if (!d.credentials || d.nextcloud_url !== c.nextcloud_url || d.nextcloud_user !== c.nextcloud_user) return endDraft(d);
  db().prepare("INSERT OR REPLACE INTO lookups (connection_id, credentials, updated_at) VALUES (?, ?, ?)").run(c.id, d.credentials, Date.now());
  dropDraft(d.id);
  await finish(c, getTransfer(c.id), "");
}

const inside = (point: string, path: string) => point === "/" ? path : path === point || path.startsWith(`${point}/`) ? path.slice(point.length) || "/" : null;

/** A folder already covers everything below it. */
export function reduceFolders(paths: string[]) {
  const all = [...new Set(paths)];
  return all.includes("/") ? ["/"] : all.filter((p) => !all.some((o) => o !== p && p.startsWith(`${o}/`)));
}

function checkCount(paths: string[]) {
  if (!paths.length) throw new Error("Bitte mindestens einen Ordner auswählen.");
  if (paths.length > 50) throw new Error("Mehr als 50 Ordner gehen nicht. Wähle besser einen gemeinsamen Ordner darüber.");
}

/** Nextcloud only mounts into a folder that exists, otherwise the mount is there but unusable. */
async function checkParent(c: Account, mounted: string[], login: Login | null, path: string) {
  const parent = path.slice(1).split("/").slice(0, -1);
  if (!parent.length) return;
  if (!login) throw new Error(`Für den Unterordner „${path.slice(1)}“ bitte zuerst „Vorhandene Ordner anzeigen“ benutzen, damit geprüft werden kann, ob es den Ordner darüber gibt.`);
  const around = mounted.find((f) => f === "/" || path.startsWith(`${f}/`));
  if (around) throw new Error(`„${path.slice(1)}“ liegt in einem eingebundenen Ordner. Bitte zuerst „${folderName(around)}“ abwählen und speichern, danach den Unterordner wählen.`);
  const top = (await list(c, login))?.find((e) => e.path === parent[0]);
  if (!top?.dir || !await list(c, login, parent.join("/"))) throw new Error(`Den Ordner „${parent.join("/")}“ gibt es in Nextcloud nicht. Bitte zuerst dort anlegen.`);
  if (top.foreign) throw new Error(`„${parent[0]}“ ist ein geteilter oder externer Ordner. Darin lässt sich nichts einbinden.`);
}

/** Which of these folders already hold files on the webspace. Unknown without a login. */
async function filled(c: Connection, login: Login, paths: string[]) {
  const names: string[] = [];
  for (const p of paths) if (own((await list(c, login, p.slice(1))) ?? []).length) names.push(folderName(p));
  return names;
}
/** Files that disappear from view once the open folders are mounted. */
export async function coveredFolders(c: Connection) {
  const login = await loginFor(c).catch(() => null);
  return login ? filled(c, login, pendingFolders(c).map((f) => f.path)).catch(() => []) : [];
}

const quoted = (names: string[]) => names.map((n) => `„${n}“`).join(", ");

/** Works at any time, except in the moment of the switch. Added folders are mounted in a second step. */
export async function changeFolders(c: Connection, wanted: string[], admin: Admin, confirmed: boolean): Promise<{ done: string } | { confirm: string }> {
  const next = reduceFolders(wanted), t = getTransfer(c.id);
  checkCount(next);
  if (t?.state === "switching") throw new Error("Gerade wird umgeschaltet. Sobald das fertig ist, lassen sich die Ordner ändern.");
  const login = await loginFor(c).catch(() => null);
  c = getConnection(c.id) ?? c;
  const have = c.folders.map((f) => f.path), added = next.filter((p) => !have.includes(p)), removed = c.folders.filter((f) => !next.includes(f.path));
  if (!added.length && !removed.length) return finish(c, t, "");
  const leaving = removed.filter((f) => f.mount_id);
  if (c.root_folder && added.length && mountedFolders(c).length > leaving.length) throw new Error("Diese Einbindung stammt aus einer älteren Version. Bitte unter „Nextcloud“ einmal die Einbindung entfernen und neu einbinden, danach gehen mehrere Ordner.");
  for (const p of added) await checkParent(c, mountedFolders(c).map((f) => f.path), login, p);
  if (leaving.length && !confirmed) return { confirm: `${quoted(leaving.map((f) => folderName(f.path)))} ${leaving.length > 1 ? "werden" : "wird"} aus Nextcloud ausgebunden. Die Dateien bleiben bei Google liegen und erscheinen erst wieder nach erneutem Auswählen und Einbinden.` };
  const hidden = login ? await filled(c, login, added).catch(() => { throw new Error("Einer der Ordner lässt sich in Nextcloud nicht öffnen."); }) : [];

  for (const f of leaving) { await unmount(c, admin, f.mount_id!); setMount(c.id, f.path, null); }
  const moving = t && ["waiting", "running", "error", "ready"].includes(t.state);
  const open = next.filter((p) => !mountedFolders(c).some((f) => f.path === p));
  // Starts over with the new choice. The bridge removes copies that do not belong there.
  if (moving && !open.length) await cancelTransfer(c, t);
  else if (moving && t.state !== "waiting" && (added.length || removed.some((f) => !f.mount_id))
    && !patchTransfer(c.id, { state: "running", message: "", snapshot: null, share_plan: null, files: 0, bytes: 0, done_files: 0, done_bytes: 0, largest: 0, shares: 0 }, t.state)) throw new Error("Der Stand hat sich gerade geändert. Bitte noch einmal versuchen.");
  replaceFolders(c.id, next);
  const hint = hidden.length && !moving ? ` In ${quoted(hidden)} liegen schon Dateien. Schalte vor dem Einbinden unter „Nextcloud“ die Übertragung ein, sonst sind sie danach verdeckt.`
    : open.length && !moving ? " Neue Ordner jetzt noch unter „Nextcloud“ einbinden." : "";
  return finish(c, moving && !open.length ? undefined : t, hint);
}

async function finish(c: Connection, t: Transfer | undefined, hint: string) {
  const login = stored(get(c.id));
  // The transfer is waiting for the very same login, so nobody has to log in twice
  if (login && t?.state === "waiting" && patchTransfer(c.id, { state: "running", login_token: null, credentials: encrypt(JSON.stringify(login)), message: "" }, "waiting")) {
    drop(c.id);
    return { done: `Gespeichert.${hint} Die Übertragung der vorhandenen Dateien beginnt jetzt.` };
  }
  return { done: `Gespeichert.${hint}` };
}
