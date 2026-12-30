"use server";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { cookies, headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { adminPasswordTooShort, MIN_ADMIN_PASSWORD, openSession, requireAdmin, requireCustomer } from "@/lib/auth";
import { bridgeAlive, createConnection, deleteConnection, getConnection, getStatus, googleClient, mountedFolders, pendingFolders, setMount, updateConnection, type Connection } from "@/lib/connections";
import { checkConfig } from "@/lib/config-lines";
import { encrypt, same } from "@/lib/crypto";
import { acceptInvite, assignConnections, checkLogin, createCustomer, createInvite, deleteCustomer, getCustomer, MIN_PASSWORD, renameCustomer, setBlocked, type Customer } from "@/lib/customers";
import { dataDir, getSetting, setSetting } from "@/lib/db";
import { adoptDraft, browse, browseDraft, changeFolders, checkNewFolders, cleanFolder, coveredFolders, endLookup, type Folders } from "@/lib/folders";
import { bytes } from "@/lib/format";
import { mailReady, sendInvite, sendTest } from "@/lib/mail";
import { SESSION } from "@/lib/session";
import { clientAddress, forgive, missed, throttled } from "@/lib/throttle";
import { blocksMount, cancelTransfer, enableTransfer, forgetCopies, getTransfer, manifestPath, patchTransfer, repeatShares, switchOver, unmountedAgain } from "@/lib/transfers";
import { checkNextcloud, mount, normalizeUrl, unmount, usedBytes } from "@/lib/nextcloud";

export type Result = { error?: string; done?: string; confirm?: string; link?: string } | null;
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function fail(e: unknown): Result {
  unstable_rethrow(e); // Redirects travel as exceptions
  return { error: e instanceof Error ? e.message : "Unbekannter Fehler." };
}

const WAIT = { error: "Zu viele Versuche. Bitte eine Minute warten." };
const address = async () => clientAddress((await headers()).get("x-forwarded-for"));

export async function login(_: Result, f: FormData): Promise<Result> {
  const expected = process.env.APP_PASSWORD;
  if (!expected) return { error: "APP_PASSWORD ist nicht gesetzt." };
  if (adminPasswordTooShort()) return { error: `APP_PASSWORD ist zu kurz. Bitte auf dem Server mindestens ${MIN_ADMIN_PASSWORD} Zeichen setzen und die App neu starten.` };
  // Per address, so nobody can lock the administrator out from elsewhere
  const key = `admin:${await address()}`;
  if (throttled(key)) return WAIT;
  if (!same(String(f.get("password") ?? ""), expected)) { missed(key); return { error: "Das Passwort stimmt nicht." }; }
  forgive(key);
  await openSession();
  redirect("/");
}

export async function customerLogin(_: Result, f: FormData): Promise<Result> {
  // Per address and account: customers behind the same connection do not block each other either
  const key = `customer:${await address()}:${text(f, "email").toLowerCase().slice(0, 254)}`;
  if (throttled(key)) return WAIT;
  // Counted before the check, so parallel attempts cannot slip through
  missed(key);
  const c = await checkLogin(text(f, "email"), String(f.get("password") ?? "").slice(0, 200));
  if (!c) return { error: "E-Mail-Adresse oder Passwort stimmt nicht." };
  forgive(key);
  await openSession(c);
  redirect("/portal");
}

export async function accept(_: Result, f: FormData): Promise<Result> {
  const password = String(f.get("password") ?? "");
  if (password.length < MIN_PASSWORD) return { error: `Das Passwort braucht mindestens ${MIN_PASSWORD} Zeichen.` };
  if (password.length > 200) return { error: "Das Passwort ist zu lang." };
  if (password !== String(f.get("repeat") ?? "")) return { error: "Die beiden Passwörter sind verschieden." };
  const c = await acceptInvite(text(f, "token"), password);
  if (!c) return { error: "Dieser Link gilt nicht mehr. Bitte lassen Sie sich einen neuen schicken." };
  await openSession(c);
  redirect("/portal");
}
export async function logout() { (await cookies()).delete(SESSION); redirect("/login"); }

async function load(f: FormData): Promise<Connection> {
  await requireAdmin();
  const c = getConnection(text(f, "id"));
  if (!c) throw new Error("Diese Verbindung gibt es nicht mehr.");
  return c;
}

const chosenFolders = (f: FormData) => f.get("scope") === "all" ? ["/"] : f.getAll("folder").map((p) => cleanFolder(String(p)));

export async function create(_: Result, f: FormData): Promise<Result> {
  await requireAdmin();
  let id: string;
  try {
    const name = text(f, "name"), user = text(f, "user");
    if (!name || !user) return { error: "Name und Nextcloud-Benutzer fehlen." };
    const url = normalizeUrl(text(f, "url"));
    await checkNextcloud(url);
    const draft = text(f, "draft"), folders = await checkNewFolders({ nextcloud_url: url, nextcloud_user: user }, draft, chosenFolders(f));
    const local = f.get("storage") === "local" && process.env.ALLOW_LOCAL_STORAGE === "1";
    id = createConnection({ name, nextcloud_url: url, nextcloud_user: user, folders, storage: local ? "local" : "gdrive" });
    if (f.get("transfer") === "yes") enableTransfer(id);
    await adoptDraft(getConnection(id)!, draft);
  } catch (e) { return fail(e); }
  redirect(`/connections/${id}`);
}

export async function saveConnection(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f), name = text(f, "name"), cache = Number(text(f, "cache"));
    if (!name) return { error: "Der Name fehlt." };
    if (!Number.isInteger(cache) || cache < 1 || cache > 500) return { error: "Der Zwischenspeicher muss zwischen 1 und 500 GB liegen." };
    updateConnection(c.id, { name, ...(cache !== c.cache_gb ? { cache_gb: cache } : {}) });
    revalidatePath("/", "layout");
    return { done: "Gespeichert." };
  } catch (e) { return fail(e); }
}

export async function saveFolder(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f), result = await changeFolders(c, chosenFolders(f),
      { user: text(f, "admin"), password: String(f.get("password") ?? "") }, f.get("confirmed") === "yes");
    revalidatePath("/", "layout");
    return result;
  } catch (e) { return fail(e); }
}
const unanswered = (e: unknown) => ({ error: e instanceof Error && !/fetch failed|timeout|aborted/i.test(e.message) ? e.message : "Nextcloud antwortet gerade nicht." });
/** Folders of the user's Nextcloud, or that a login is needed first. */
export async function browseAction(id: string, path: string): Promise<Folders | { error: string }> {
  await requireAdmin();
  try {
    const c = getConnection(String(id));
    return c ? await browse(c, String(path)) : { error: "Diese Verbindung gibt es nicht mehr." };
  } catch (e) { return unanswered(e); }
}
/** The same before the connection exists. */
export async function browseDraftAction(draft: string, url: string, path: string): Promise<(Folders & { draft: string }) | { error: string }> {
  await requireAdmin();
  try { return await browseDraft(String(draft), String(url).trim(), String(path)); } catch (e) { return unanswered(e); }
}

function clientInput(f: FormData) {
  const clientId = text(f, "client_id"), secret = text(f, "client_secret");
  if (!/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId)) throw new Error("Die Client-ID sieht so aus: 1234-abc.apps.googleusercontent.com");
  if (!secret) throw new Error("Das Client-Secret fehlt.");
  if (secret.length > 200 || /\s/.test(secret)) throw new Error("Das Client-Secret ist ungültig.");
  return { clientId, secret: encrypt(secret) };
}
/** Google shows files only to the project that created them, so a connection with files must stay in its project. */
function keepsProject(c: Connection, clientId: string) {
  const current = googleClient(c);
  if (c.folder_id && current && current.id.split("-")[0] !== clientId.split("-")[0]) {
    throw new Error(`Für „${c.name}“ liegen schon Dateien bei Google. Mit einem Client aus einem anderen Google-Projekt wären sie nicht mehr erreichbar. Bitte einen Client aus demselben Projekt benutzen.`);
  }
}
function setOwnClient(c: Connection, f: FormData): Result {
  const { clientId, secret } = clientInput(f);
  keepsProject(c, clientId);
  // A refresh token only works with the client that requested it
  updateConnection(c.id, { client_id: clientId, client_secret: secret, ...(googleClient(c)?.id === clientId ? {} : { refresh_token: null }) });
  revalidatePath("/", "layout");
  return { done: "Gespeichert. Jetzt mit Google verbinden." };
}

export async function saveClient(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f);
    return c.storage === "gdrive" ? setOwnClient(c, f) : { error: "Diese Verbindung benutzt kein Google Drive." };
  } catch (e) { return fail(e); }
}
export async function saveOwnClient(_: Result, f: FormData): Promise<Result> {
  const customer = await requireCustomer();
  try {
    const c = getConnection(text(f, "id"));
    if (!c || c.customer_id !== customer.id || c.storage !== "gdrive") return { error: "Diese Verbindung gibt es nicht." };
    return setOwnClient(c, f);
  } catch (e) { return fail(e); }
}

export async function toggle(_: Result, f: FormData): Promise<Result> {
  try { const c = await load(f); updateConnection(c.id, { enabled: c.enabled ? 0 : 1 }); revalidatePath("/", "layout"); return null; }
  catch (e) { return fail(e); }
}

export async function mountAction(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f), admin = { user: text(f, "admin"), password: String(f.get("password") ?? "") };
    const open = pendingFolders(c);
    if (!open.length) return { error: "Alle Ordner sind schon eingebunden." };
    if (blocksMount(getTransfer(c.id))) return { error: "Zuerst die vorhandenen Dateien übertragen oder die Übertragung ausschalten." };
    if (!bridgeAlive() || getStatus(c.id)?.state !== "running") return { error: "Die Brücke läuft noch nicht. Bitte zuerst den Speicher verbinden." };
    if (c.root_folder || open.some((x) => !x.ready)) return { error: "Die Brücke legt die Ordner gerade an. Bitte in ein paar Sekunden noch einmal versuchen." };
    const used = await usedBytes(c, admin);
    if (open[0]!.path === "/" && used > 0 && f.get("confirmed") !== "yes") {
      return { confirm: `${c.nextcloud_user} hat schon ${bytes(used)} in Nextcloud. Diese Dateien werden nicht gelöscht, sind nach dem Einbinden aber nicht mehr sichtbar, bis du sie umziehst.` };
    }
    const covered = open[0]!.path === "/" ? [] : await coveredFolders(c);
    if (covered.length && f.get("confirmed") !== "yes") return { confirm: `In ${covered.map((n) => `„${n}“`).join(", ")} liegen schon Dateien. Sie werden nicht gelöscht, sind nach dem Einbinden aber verdeckt. Sollen sie zu Google, schalte vorher die Übertragung ein.` };
    for (const x of open) { setMount(c.id, x.path, await mount(c, admin, x.path)); await forgetCopies(c.id); }
    revalidatePath("/", "layout");
    return { done: "Eingebunden." };
  } catch (e) { revalidatePath("/", "layout"); return fail(e); }
}

export async function unmountAction(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f);
    if (!mountedFolders(c).length) return { error: "Hier ist nichts eingebunden." };
    for (const x of mountedFolders(c)) { await unmount(c, { user: text(f, "admin"), password: String(f.get("password") ?? "") }, x.mount_id!); setMount(c.id, x.path, null); }
    revalidatePath("/", "layout");
    return { done: "Die Einbindung ist entfernt." };
  } catch (e) { return fail(e); }
}

export async function checkConfigAction(_: Result, f: FormData): Promise<Result> {
  try {
    await checkConfig(await load(f), { user: text(f, "admin"), password: String(f.get("password") ?? "") });
    revalidatePath("/", "layout");
    return { done: "Geprüft." };
  } catch (e) { return fail(e); }
}

export async function remove(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f), s = getStatus(c.id);
    if (mountedFolders(c).length) return { error: "Bitte zuerst die Einbindung in Nextcloud entfernen." };
    if (s && (s.pending > 0 || (s.state !== "running" && s.cache_bytes > 0))) {
      return { error: "Auf der Brücke liegen vielleicht noch Dateien, die nicht bei Google angekommen sind. Löschen geht erst, wenn sie läuft und nichts mehr wartet." };
    }
    const t = getTransfer(c.id);
    if (t?.state === "switching" || t?.state === "purging") return { error: "Die Übertragung der vorhandenen Dateien läuft gerade noch." };
    if (t && t.state !== "switched") await cancelTransfer(c, t);
    await endLookup(c);
    deleteConnection(c.id);
    // The bridge process needs a moment to end rclone before its cache can go
    await new Promise((r) => setTimeout(r, 4_000));
    await rm(join(dataDir(), "cache", c.id), { recursive: true, force: true });
    await rm(manifestPath(c.id), { force: true });
  } catch (e) { return fail(e); }
  revalidatePath("/", "layout");
  redirect("/");
}

/** Falls back to a link to pass on by hand, so a broken mail server never blocks an invitation. */
async function invite(c: Customer, byMail: boolean): Promise<Result> {
  const link = createInvite(c.id);
  if (!byMail) return { done: "Dieser Link gilt 7 Tage und nur einmal. Ältere Links sind ungültig.", link };
  if (!mailReady()) return { done: "Der E-Mail-Versand ist noch nicht eingerichtet. Gib diesen Link selbst weiter:", link };
  try { await sendInvite(c, link); return { done: `Einladung an ${c.email} gesendet.` }; }
  catch (e) { return { error: `${(e as Error).message} Gib diesen Link selbst weiter:`, link }; }
}
async function loadCustomer(f: FormData) {
  await requireAdmin();
  const c = getCustomer(text(f, "customer"));
  if (!c) throw new Error("Diesen Kunden gibt es nicht mehr.");
  return c;
}

export async function addCustomer(_: Result, f: FormData): Promise<Result> {
  await requireAdmin();
  try {
    const c = createCustomer(text(f, "name"), text(f, "email"));
    assignConnections(c.id, f.getAll("connections").map(String));
    const result = await invite(c, true);
    revalidatePath("/", "layout");
    return result;
  } catch (e) { return fail(e); }
}
export async function saveCustomer(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await loadCustomer(f);
    renameCustomer(c, text(f, "name"), text(f, "email"));
    assignConnections(c.id, f.getAll("connections").map(String));
    revalidatePath("/", "layout");
    return { done: "Gespeichert." };
  } catch (e) { return fail(e); }
}
async function reinvite(f: FormData, byMail: boolean): Promise<Result> {
  try {
    const c = await loadCustomer(f);
    if (c.blocked) return { error: "Der Zugang ist gesperrt. Bitte zuerst entsperren." };
    return await invite(c, byMail);
  } catch (e) { return fail(e); }
}
export async function mailInvite(_: Result, f: FormData) { return reinvite(f, true); }
export async function linkInvite(_: Result, f: FormData) { return reinvite(f, false); }
export async function toggleCustomer(_: Result, f: FormData): Promise<Result> {
  try { const c = await loadCustomer(f); setBlocked(c.id, !c.blocked); revalidatePath("/", "layout"); return null; } catch (e) { return fail(e); }
}
export async function removeCustomer(_: Result, f: FormData): Promise<Result> {
  try { deleteCustomer((await loadCustomer(f)).id); } catch (e) { return fail(e); }
  revalidatePath("/", "layout");
  redirect("/customers");
}

export async function saveMail(_: Result, f: FormData): Promise<Result> {
  await requireAdmin();
  try {
    const host = text(f, "host"), port = Number(text(f, "port")), from = text(f, "from"), user = text(f, "user"), password = String(f.get("password") ?? "");
    if (!/^[a-z0-9.-]+$/i.test(host)) return { error: "Der Mailserver ist ungültig." };
    if (!Number.isInteger(port) || port < 1 || port > 65535) return { error: "Der Port ist ungültig." };
    if (!/^[^\r\n]*@[^\r\n]+$/.test(from)) return { error: "Der Absender ist ungültig." };
    // A stored password only ever goes to the server it was entered for
    const moved = host !== getSetting("smtp_host") || user !== getSetting("smtp_user");
    if (user && !password && (moved || !getSetting("smtp_password"))) return { error: "Bitte das Passwort für diesen Server eintragen." };
    if (password || moved) setSetting("smtp_password", password ? encrypt(password) : "");
    for (const [k, v] of Object.entries({ host, port: String(port), from, user })) setSetting(`smtp_${k}`, v);
    revalidatePath("/", "layout");
    return { done: "Gespeichert." };
  } catch (e) { return fail(e); }
}
export async function testMail(_: Result, f: FormData): Promise<Result> {
  await requireAdmin();
  try { await sendTest(text(f, "to")); return { done: "Testnachricht gesendet." }; } catch (e) { return fail(e); }
}

async function loadTransfer(f: FormData) {
  const c = await load(f), t = getTransfer(c.id);
  if (!t) throw new Error("Für diese Verbindung ist keine Übertragung eingeschaltet.");
  return { c, t };
}
export async function enableTransferAction(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f);
    if (!pendingFolders(c).length) return { error: "Alle Ordner sind schon eingebunden. Bitte zuerst die Einbindung entfernen." };
    enableTransfer(c.id);
    revalidatePath("/", "layout");
    return null;
  } catch (e) { return fail(e); }
}
export async function cancelTransferAction(_: Result, f: FormData): Promise<Result> {
  try { const { c, t } = await loadTransfer(f); await cancelTransfer(c, t); revalidatePath("/", "layout"); return null; } catch (e) { return fail(e); }
}
export async function retryTransferAction(_: Result, f: FormData): Promise<Result> {
  try { const { c } = await loadTransfer(f); patchTransfer(c.id, { state: "running", message: "" }, "error"); revalidatePath("/", "layout"); return null; } catch (e) { return fail(e); }
}
export async function switchAction(_: Result, f: FormData): Promise<Result> {
  try {
    const { c, t } = await loadTransfer(f);
    if (!pendingFolders(c).length && t.state !== "switching") return { error: "Alle Ordner sind schon eingebunden." };
    if (!bridgeAlive() || getStatus(c.id)?.state !== "running") return { error: "Die Brücke läuft gerade nicht. Bitte gleich noch einmal versuchen." };
    if (f.get("confirmed") !== "yes") return { confirm: `Die Originale von ${c.nextcloud_user} wandern jetzt in den Papierkorb der Nextcloud.${t.shares ? " Freigaben werden danach neu angelegt." : ""}` };
    const again = await switchOver(c, t, { user: text(f, "admin"), password: String(f.get("password") ?? "") });
    revalidatePath("/", "layout");
    return again ? { error: again } : { done: "Umgeschaltet." };
  } catch (e) { revalidatePath("/", "layout"); return fail(e); }
}
export async function repeatSharesAction(_: Result, f: FormData): Promise<Result> {
  try {
    const { c, t } = await loadTransfer(f), left = await repeatShares(c, t, { user: text(f, "admin"), password: String(f.get("password") ?? "") });
    revalidatePath("/", "layout");
    return left ? { error: `${left} Freigaben ließen sich weiterhin nicht anlegen.` } : { done: "Alle Freigaben sind angelegt." };
  } catch (e) { return fail(e); }
}
export async function purgeAction(_: Result, f: FormData): Promise<Result> {
  try {
    const { c, t } = await loadTransfer(f);
    const lost = unmountedAgain(c, t);
    if (lost.length) return { error: `Nicht mehr eingebunden: ${lost.join(", ")}. Deshalb wird nichts gelöscht.` };
    if (f.get("confirmed") !== "yes") return { confirm: `${t.files} Originale (${bytes(t.bytes)}) werden aus dem Papierkorb der Nextcloud gelöscht. Danach gibt es sie nur noch bei Google. Das lässt sich nicht rückgängig machen.` };
    if (!patchTransfer(c.id, { state: "purging", message: "" }, "switched")) return { error: "Hier gibt es gerade nichts zu löschen." };
    revalidatePath("/", "layout");
    return null;
  } catch (e) { return fail(e); }
}
