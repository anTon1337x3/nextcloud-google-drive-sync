// Copies existing Nextcloud files to the storage and compares every byte before anything may be deleted
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { folderName, getConnection, mountedFolders, pendingFolders, storageReady, type Connection } from "../lib/connections.ts";
import { decrypt, encrypt } from "../lib/crypto.ts";
import { driveQuota } from "../lib/google.ts";
import { planShares } from "../lib/shares.ts";
import { adoptUser, getTransfer, listTransfers, loginOf, manifestPath, patchTransfer, sameSnapshot, sealPlan, snapshotOf, topEntries, type Transfer } from "../lib/transfers.ts";
import { finishLogin, isForeign, list, LoginRejected, purge, revoke, whoami, type Entry, type Login } from "../lib/webdav.ts";
import { sweepLookups } from "../lib/folders.ts";
import { at, explain, rclone, remoteOf, type Env } from "./remote.ts";
import { AppError, pack, say, sayOf, unreachable } from "../lib/i18n.ts";

const BATCH_FILES = 100, BATCH_BYTES = 1e9, RETRY_MS = 60_000, RECHECK_MS = 10 * 60_000;
const jobs = new Map<string, { abort: AbortController; done: Promise<void>; folder: string }>();
let sweepAt = 0;
/** Makes the running bridge read its folders again. */
type Refresh = (id: string) => Promise<void>;
const pause = new Map<string, number>();
/** Needs a person: retrying alone does not help. */
class Blocked extends AppError {}

async function walk(c: Connection, l: Login, signal: AbortSignal) {
  for (const f of pendingFolders(c)) if (await isForeign(c, l, f.path.slice(1))) throw new Blocked("“{folder}” is already an external or shared folder in Nextcloud. Nothing is transferred from it.", { folder: folderName(f.path) });
  const top = await topEntries(c, l), files: Entry[] = [], empty: string[] = [];
  const queue = top.filter((e) => e.dir);
  const take = (entries: Entry[]) => { for (const e of entries) {
    if (e.encrypted) throw new Blocked("“{path}” is end-to-end encrypted. Such folders cannot be transferred.", { path: e.path });
    if (/[\r\n]/.test(e.path)) throw new Blocked("The name “{path}” contains a line break. Please rename it in Nextcloud.", { path: e.path });
    if (!e.dir) files.push(e);
  } };
  take(top);
  let active = 0, failed: unknown;
  await new Promise<void>((done) => {
    const next = () => {
      if (failed || signal.aborted || (!queue.length && !active)) { if (!active) done(); return; }
      while (active < 4 && queue.length) {
        const dir = queue.shift()!;
        active++;
        list(c, l, dir.path).then((children) => {
          if (!children) return; // Deleted meanwhile, the next round notices
          const alien = children.find((e) => e.foreign);
          if (alien) throw new Blocked("“{folder}” contains the shared or external folder “{name}”. Please move it to the top level in Nextcloud.", { folder: dir.path, name: alien.path.split("/").pop()! });
          take(children);
          if (!children.length) empty.push(dir.path);
          queue.push(...children.filter((e) => e.dir));
        }).catch((e) => { failed ??= e; }).finally(() => { active--; next(); });
      }
    };
    next();
  });
  if (failed) throw failed;
  signal.throwIfAborted();
  return { snapshot: snapshotOf(top), files, empty };
}

async function copyAll(c: Connection, l: Login, signal: AbortSignal, refresh: Refresh) {
  const target = remoteOf(c), path = manifestPath(c.id);
  if (!target) throw new Blocked("The Google client is missing.");
  const { out: obscured, code } = await rclone(["obscure", "-"], target.env, signal, l.password);
  if (code) throw new AppError("rclone could not be started.");
  const env: Env = { ...target.env, RCLONE_CONFIG_NC_TYPE: "webdav", RCLONE_CONFIG_NC_VENDOR: "nextcloud", RCLONE_CONFIG_NC_USER: l.user, RCLONE_CONFIG_NC_PASS: obscured.trim(),
    RCLONE_CONFIG_NC_URL: `${c.nextcloud_url}/remote.php/dav/files/${encodeURIComponent(c.nextcloud_user)}` };
  const source = "nc:";
  const run = async (args: string[], input = "") => {
    const r = await rclone(args, env, signal, input);
    signal.throwIfAborted();
    if (r.code) {
      const line = r.err.split("\n").find((x) => /ERROR|CRITICAL|Fatal/i.test(x)) ?? "";
      console.log(`[${c.name}] transfer: ${line.replace(/https?:\/\/\S+/g, "<url>").slice(0, 300)}`);
      throw new AppError(explain(r.err) ?? say("There was an error during the transfer. The bridge will try again shortly."));
    }
    return r.out;
  };

  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  if (!existsSync(path)) writeFileSync(path, "", { mode: 0o600 });
  // One line per file: path and the etag it had when verified, empty while unverified. A null removes it. Survives restarts.
  // Lines starting with a slash name the folders whose place at the target was empty at first.
  const verified = new Map<string, string>(), checked = new Set<string>();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    let entry: [string, string | null];
    try { entry = JSON.parse(line); } catch { continue; } // An interrupted write leaves half a line
    if (entry[0].startsWith("/")) checked.add(entry[0]);
    else if (entry[1] === null) verified.delete(entry[0]); else verified.set(entry[0], entry[1]);
  }
  const note = (entries: [string, string | null][]) => {
    appendFileSync(path, `\n${entries.map((e) => JSON.stringify(e)).join("\n")}\n`);
    for (const [p, tag] of entries) if (tag === null) verified.delete(p); else verified.set(p, tag);
  };

  // Never mixes with or overwrites files that are already there
  for (const f of pendingFolders(c)) if (!checked.has(f.path)) {
    if ((await run(["lsf", at(target, f.path.slice(1)), "-R", "--files-only"])).trim()) throw new Blocked("The target already has files for “{folder}”. A transfer only goes into an empty folder.", { folder: folderName(f.path) });
    appendFileSync(path, `\n${JSON.stringify([f.path, "checked"])}\n`);
  }

  for (;;) {
    const { snapshot, files, empty } = await walk(c, l, signal);
    const wanted = new Map([...files.map((f) => [f.path, f.etag] as const), ...empty.map((d) => [`${d}/`, "dir"] as const)]);
    const todo = files.filter((f) => verified.get(f.path) !== f.etag); let dirs = empty.filter((d) => !verified.has(`${d}/`));
    const gone = [...verified.keys()].filter((p) => !wanted.has(p));
    const largest = files.reduce((n, f) => Math.max(n, f.size), 0);
    const total = files.reduce((n, f) => n + f.size, 0), left = todo.reduce((n, f) => n + f.size, 0);
    let doneFiles = files.length - todo.length, doneBytes = total - left;
    const progress = () => patchTransfer(c.id, { files: files.length, bytes: total, largest, done_files: doneFiles, done_bytes: doneBytes, message: "" }, "running");
    progress();
    if (!todo.length && !dirs.length && !gone.length) {
      if (!sameSnapshot(snapshot, snapshotOf(await topEntries(c, l)))) continue;
      const plan = await planShares(c, l);
      signal.throwIfAborted();
      // Before anybody can switch: the bridge still remembers an empty folder
      await refresh(c.id);
      patchTransfer(c.id, { state: "ready", snapshot: JSON.stringify(snapshot), shares: plan.items.length + plan.skipped.length, share_plan: sealPlan(plan), message: "" }, "running");
      return;
    }
    if (c.storage === "gdrive") {
      const q = await driveQuota(c);
      if (q.limit && q.limit - q.used < left) throw new Blocked("Only {free} are free at Google, {needed} are still needed.", { free: { bytes: Math.max(0, q.limit - q.used) }, needed: { bytes: left } });
    }
    // Files the customer deleted or renamed after they were copied
    const goneFiles = gone.filter((p) => !p.endsWith("/"));
    if (goneFiles.length) await run(["delete", target.remote, "--files-from-raw", "-"], goneFiles.join("\n"));
    if (gone.length) {
      // Also clears folders that are empty now, but never near a mounted one. Wanted empty ones are created again below.
      const cleared = [...new Set(gone.filter((p) => p.includes("/")).map((p) => p.split("/")[0]!))]
        .filter((name) => !mountedFolders(c).some((f) => `${f.path}/`.startsWith(`/${name}/`)));
      for (const name of cleared) await run(["rmdirs", at(target, name)]).catch(() => signal.throwIfAborted());
      const again = [...verified.keys()].filter((p) => p.endsWith("/") && cleared.includes(p.split("/")[0]!));
      note([...new Set([...gone, ...again])].map((p) => [p, null]));
      dirs = empty.filter((d) => !verified.has(`${d}/`));
      for (const f of pendingFolders(c)) if (f.path !== "/") await run(["mkdir", at(target, f.path.slice(1))]);
    }
    while (todo.length) {
      const batch: Entry[] = [];
      for (let size = 0; todo.length && batch.length < BATCH_FILES && (!batch.length || size + todo[0]!.size <= BATCH_BYTES); size += batch.at(-1)!.size) batch.push(todo.shift()!);
      const names = batch.map((f) => f.path).join("\n");
      // Noted before the copy, so a crash or a rename in between leaves no stray file behind
      note(batch.map((f) => [f.path, ""]));
      await run(["copy", source, target.remote, "--files-from-raw", "-", "--no-traverse", "--ignore-times", "--transfers", "6"], names);
      // Downloads both sides again: size and date alone are not enough before a deletion
      const matching = new Set((await run(["check", source, target.remote, "--download", "--one-way", "--files-from-raw", "-", "--match", "-", "--checkers", "6"], names)).split("\n"));
      const ok = batch.filter((f) => matching.has(f.path));
      if (ok.length) note(ok.map((f) => [f.path, f.etag]));
      doneFiles += ok.length; doneBytes += ok.reduce((n, f) => n + f.size, 0);
      progress();
    }
    for (const d of dirs) { await run(["mkdir", at(target, d)]); note([[`${d}/`, "dir"]]); }
  }
}

async function step(c: Connection, t: Transfer, signal: AbortSignal, refresh: Refresh) {
  if (t.state === "waiting") {
    if (!t.login_token) return;
    const login = await finishLogin(c, decrypt(t.login_token));
    if (!login) return;
    const id = await whoami(c, login), refused = id ? adoptUser(c, id) : say("Nextcloud does not reveal who logged in. Please log in again.");
    if (refused) {
      await revoke(c, login);
      patchTransfer(c.id, { login_token: null, message: pack(refused) });
      return;
    }
    patchTransfer(c.id, { state: "running", login_token: null, credentials: encrypt(JSON.stringify(login)), message: "" }, "waiting");
    return;
  }
  const login = loginOf(t);
  if (!login) return;
  // The bridge first gives every folder its place
  if (t.state === "running" && (c.root_folder || pendingFolders(c).some((f) => !f.ready))) return;
  if (t.state === "running") { if (storageReady(c) && c.enabled) await copyAll(c, login, signal, refresh); }
  else if (t.state === "ready" && Date.now() - t.updated_at > RECHECK_MS) {
    const same = sameSnapshot(JSON.parse(t.snapshot!), snapshotOf(await topEntries(c, login)));
    patchTransfer(c.id, same ? { message: "" } : { state: "running", snapshot: null }, "ready");
  } else if (t.state === "purging") {
    for (const item of (JSON.parse(t.trash ?? '{"ours":[]}') as { ours: string[] }).ours) { signal.throwIfAborted(); await purge(c, login, item); }
    await revoke(c, login);
    patchTransfer(c.id, { state: "done", credentials: null, snapshot: null, trash: null, message: "" }, "purging");
    rmSync(manifestPath(c.id), { force: true });
  }
}

/** Called every two seconds. Starts at most one job per connection and ends jobs that are no longer wanted. */
const scope = (c: Connection) => JSON.stringify(pendingFolders(c).map((f) => f.path));
export function syncTransfers(refresh: Refresh) {
  const rows = new Map(listTransfers().map((t) => [t.connection_id, t]));
  for (const [id, job] of jobs) {
    const c = getConnection(id);
    if (!rows.has(id) || !c?.enabled || scope(c) !== job.folder) job.abort.abort();
  }
  if (Date.now() > sweepAt) { sweepAt = Date.now() + 5 * 60_000; sweepLookups().catch(() => {}); }
  for (const t of rows.values()) {
    const c = getConnection(t.connection_id), id = t.connection_id;
    if (!c || jobs.has(id) || (pause.get(id) ?? 0) > Date.now() || ["error", "switching", "switched", "done"].includes(t.state)) continue;
    const abort = new AbortController();
    const done = step(c, t, abort.signal, refresh).then(() => { pause.delete(id); }, (e) => {
      if (abort.signal.aborted || !getTransfer(id)) return;
      const message = pack(sayOf(e));
      if (e instanceof LoginRejected && t.state !== "purging") patchTransfer(id, { state: "waiting", credentials: null, message }, t.state);
      else if (e instanceof Blocked) patchTransfer(id, { state: "error", message }, t.state);
      else { pause.set(id, Date.now() + RETRY_MS); patchTransfer(id, { message: unreachable(e) ? pack(say("Nextcloud is not responding right now. The bridge keeps trying.")) : message }, t.state); }
    }).finally(() => { jobs.delete(id); });
    jobs.set(id, { abort, done, folder: scope(c) });
  }
}
export async function stopTransfers() {
  for (const j of jobs.values()) j.abort.abort();
  await Promise.all([...jobs.values()].map((j) => j.done));
}
