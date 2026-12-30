import { rm } from "node:fs/promises";
import { join } from "node:path";
import { decrypt, encrypt } from "./crypto.ts";
import { folderName, getConnection, mountedFolders, pendingFolders, setMount, updateConnection, type Connection } from "./connections.ts";
import { dataDir, db } from "./db.ts";
import { mount, unmount, type Admin } from "./nextcloud.ts";
import { allowAddresses, handOver, planShares, recreate, resetAddresses, takeBack, type SharePlan } from "./shares.ts";
import { beginLogin, dav, fileUrl, list, listTrash, restore, revoke, type Entry, type Login } from "./webdav.ts";
import { AppError, say, sayOf, type Message } from "./i18n.ts";

/**
 * Moves files a customer already has in Nextcloud to the storage behind the bridge.
 * waiting (for the Nextcloud login) > running (copy and compare) > ready > switching > switched (old files in the trash) > purging > done
 */
export type TransferState = "waiting" | "running" | "error" | "ready" | "switching" | "switched" | "purging" | "done";
export type Transfer = { connection_id: string; state: TransferState; login_token: string | null; credentials: string | null;
  files: number; bytes: number; done_files: number; done_bytes: number; /** Size of the biggest file. */ largest: number; shares: number; message: string;
  snapshot: string | null; trash: string | null; share_plan: string | null; updated_at: number };
type Trash = { before: string[]; ours: string[]; /** The folders this transfer is about. */ folders?: string[] };

export const getTransfer = (id: string) => db().prepare("SELECT * FROM transfers WHERE connection_id = ?").get(id) as unknown as Transfer | undefined;
export const listTransfers = () => db().prepare("SELECT * FROM transfers").all() as unknown as Transfer[];
/** For all folders that are not mounted yet. A finished transfer makes room for the next one. */
export function enableTransfer(id: string) {
  db().prepare("DELETE FROM transfers WHERE connection_id = ? AND state = 'done'").run(id);
  db().prepare("INSERT OR IGNORE INTO transfers (connection_id, updated_at) VALUES (?, ?)").run(id, Date.now());
}
export const manifestPath = (id: string) => join(dataDir(), "transfer", `${id}.jsonl`);
/** Once a folder is mounted, the bridge holds the only copy. No later transfer may tidy up there. */
export const forgetCopies = (id: string) => rm(manifestPath(id), { force: true });
/** Before the switch nothing was changed in Nextcloud, so the transfer can simply be dropped. */
export const cancellable = (t: Transfer) => ["waiting", "running", "error", "ready", "done"].includes(t.state);
export const blocksMount = (t: Transfer | undefined) => Boolean(t && !["switched", "purging", "done"].includes(t.state));
const STUCK_MS = 15 * 60_000;
export const switchable = (t: Transfer) => t.state === "ready" || (t.state === "switching" && Date.now() - t.updated_at > STUCK_MS);

/** With `from`, the change only happens if nobody else changed the state in the meantime. */
export function patchTransfer(id: string, patch: Partial<Omit<Transfer, "connection_id" | "updated_at">>, from?: TransferState) {
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  return Number(db().prepare(`UPDATE transfers SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE connection_id = ?${from ? " AND state = ?" : ""}`)
    .run(...keys.map((k) => patch[k] ?? null), Date.now(), id, ...(from ? [from] : [])).changes) > 0;
}
export const loginOf = (t: Transfer): Login | null => t.credentials ? JSON.parse(decrypt(t.credentials)) : null;

/** Encrypted, because it contains link addresses and new passwords. */
export const planOf = (t: Transfer): SharePlan | null => t.share_plan ? JSON.parse(decrypt(t.share_plan)) : null;
export const sealPlan = (p: SharePlan) => encrypt(JSON.stringify(p));

/** Whoever logs in and grants access is the account of this connection. Returns why not, or nothing. */
export function adoptUser(c: Connection, user: string): Message | null {
  const now = getConnection(c.id), t = getTransfer(c.id);
  if (!now || now.nextcloud_user === user) return null;
  if (mountedFolders(now).length) return say("“{user}” logged in, but the bridge is mounted for “{current}”. Remove the mount first to use another account.", { user, current: now.nextcloud_user });
  if (t && !["waiting", "done"].includes(t.state)) return say("“{user}” logged in, but the files of “{current}” are being transferred. Turn off the transfer first to use another account.", { user, current: now.nextcloud_user });
  updateConnection(c.id, { nextcloud_user: user });
  return null;
}

export async function startLogin(c: Connection) {
  const { token, url } = await beginLogin(c);
  patchTransfer(c.id, { login_token: encrypt(token), message: "" });
  return url;
}
export async function cancelTransfer(c: Connection, t: Transfer) {
  if (!cancellable(t)) throw new AppError("The transfer has already been switched over and can no longer be cancelled.");
  if (!db().prepare("DELETE FROM transfers WHERE connection_id = ? AND state = ?").run(c.id, t.state).changes) throw new AppError("The state has just changed. Please try again.");
  const login = loginOf(t);
  if (login) await revoke(c, login);
}

/** Shares from others and external folders stay in Nextcloud and are left alone. */
export const own = (entries: Entry[]) => entries.filter((e) => !e.foreign);
export const snapshotOf = (entries: Entry[]) => Object.fromEntries(own(entries).map((e) => [e.path, e.etag]));
/** What lies directly in the folders that are not mounted yet. */
export async function topEntries(c: Connection, l: Login) {
  const all: Entry[] = [];
  for (const f of pendingFolders(c)) all.push(...own((await list(c, l, f.path.slice(1))) ?? []));
  return all;
}
export function sameSnapshot(a: Record<string, string>, b: Record<string, string>) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

export async function switchOver(c: Connection, t: Transfer, admin: Admin): Promise<Message | null> {
  const login = loginOf(t), retry = t.state === "switching";
  if (c.root_folder) throw new AppError("The bridge is rearranging the files. Please try again in a moment.");
  if (!login || !t.snapshot) throw new AppError("The transfer is not finished yet.");
  if (!switchable(t) || !db().prepare("UPDATE transfers SET state = 'switching', message = '', updated_at = ? WHERE connection_id = ? AND state = ? AND updated_at = ?")
    .run(Date.now(), c.id, t.state, t.updated_at).changes) throw new AppError("The switch is already running.");
  const expected = JSON.parse(t.snapshot) as Record<string, string>;
  const again = () => { patchTransfer(c.id, { state: "running", snapshot: null, trash: null, share_plan: null }); return say("Something has changed in Nextcloud since the comparison. The bridge is catching up, please switch over again afterwards."); };
  let trash: Trash | null = retry && t.trash ? JSON.parse(t.trash) : null, touched = Boolean(trash);
  const names = new Set(Object.keys(expected));
  // Before anything moves, so a repeated switch must not read the shares again
  let plan: SharePlan = (touched && planOf(t)) || { items: [], skipped: [] }, planned = touched;
  const savePlan = () => { patchTransfer(c.id, { share_plan: sealPlan(plan) }); };
  const collect = async () => {
    const before = new Set(trash!.before);
    trash!.ours = (await listTrash(c, login)).filter((x) => !before.has(x.href) && names.has(x.from)).map((x) => x.href);
    patchTransfer(c.id, { trash: JSON.stringify(trash) });
  };
  const undo = async () => {
    for (const f of mountedFolders(getConnection(c.id) ?? c)) if (trash!.folders?.includes(f.path)) { await unmount(c, admin, f.mount_id!); setMount(c.id, f.path, null); }
    await collect();
    for (const item of trash!.ours) await restore(c, login, item);
    // The old shares come back with the files, only the links lack their address
    await takeBack(c, login, plan);
  };
  try {
    const now = await topEntries(c, login);
    // After an interrupted switch some files are already in the trash, but nothing new may have appeared
    const unchanged = retry ? now.every((e) => expected[e.path] === e.etag) : sameSnapshot(expected, snapshotOf(now));
    if (!unchanged) { if (touched) { await allowAddresses(c, admin, plan); await undo(); } return again(); }
    if (!trash) { trash = { before: (await listTrash(c, login)).map((x) => x.href), ours: [], folders: pendingFolders(c).map((f) => f.path) }; patchTransfer(c.id, { trash: JSON.stringify(trash) }); }
    // Proves that Nextcloud reaches the bridge and the administrator may mount, before any file is touched
    const probe = await mount(c, admin, "/", `/cloud-bridge-test-${c.id.slice(0, 6)}`);
    await unmount(c, admin, probe);
    if (!touched) plan = await planShares(c, login);
    planned = true;
    await allowAddresses(c, admin, plan);
    savePlan();
    touched = true;
    await handOver(c, login, plan);
    savePlan();
    for (const e of now) {
      // A file changed in the last moment must not disappear. Folders need a look, files can rely on If-Match.
      let status = 412;
      if (!e.dir) ({ status } = await dav(c, login, "DELETE", fileUrl(c, e.path), { "If-Match": e.etag }));
      else {
        const r = await dav(c, login, "PROPFIND", fileUrl(c, e.path), { Depth: "0" });
        if (r.text.includes(e.etag.replaceAll('"', "&quot;")) || r.text.includes(e.etag)) ({ status } = await dav(c, login, "DELETE", fileUrl(c, e.path)));
      }
      if (status === 412) { await undo(); return again(); }
      if (status !== 204 && status !== 404) throw new AppError("Nextcloud does not move “{path}” to the trash (status {status}).", { path: e.path, status });
    }
    await collect();
    for (const f of pendingFolders(c)) setMount(c.id, f.path, await mount(c, admin, f.path));
    patchTransfer(c.id, { state: "switched", message: "" });
    await forgetCopies(c.id);
    // The files are safe by now. Shares that fail stay in the plan and can be repeated.
    await recreate(c, login, plan, savePlan).catch((e) => console.error("shares:", e instanceof Error ? e.message : e));
    return null;
  } catch (e) {
    const why = sayOf(e);
    if (!touched) { patchTransfer(c.id, { state: "ready", trash: null }); throw e; }
    if (getTransfer(c.id)?.state === "switched") throw e;
    try { await undo(); patchTransfer(c.id, { state: "running", snapshot: null, trash: null, share_plan: null }); }
    catch (inner) { throw new AppError([why, say("Bringing the files back did not fully work: {reason} All files also exist at Google. You can try the switch again in 15 minutes.", { reason: sayOf(inner) })]); }
    throw new AppError([why, say("All files and shares are back in their place in Nextcloud.")]);
  } finally {
    await resetAddresses(c, admin, plan).catch(() => {});
    if (planned && getTransfer(c.id)?.share_plan) savePlan();
  }
}

export async function repeatShares(c: Connection, t: Transfer, admin: Admin) {
  const login = loginOf(t), plan = planOf(t);
  if (!login || !plan || t.state !== "switched" || !mountedFolders(c).length) throw new AppError("There are no shares to create here.");
  const save = () => { patchTransfer(c.id, { share_plan: sealPlan(plan) }); };
  await allowAddresses(c, admin, plan);
  save();
  try { await recreate(c, login, plan, save); } finally { await resetAddresses(c, admin, plan).catch(() => {}); save(); }
  return plan.items.filter((s) => !s.done).length;
}

/** Folders whose originals are in the trash, but that are not mounted any more. */
export function unmountedAgain(c: Connection, t: Transfer) {
  const folders = (JSON.parse(t.trash ?? "{}") as Partial<Trash>).folders, mounted = mountedFolders(c).map((f) => f.path);
  return folders ? folders.filter((p) => !mounted.includes(p)).map(folderName) : mounted.length ? [] : [say("all folders")];
}
