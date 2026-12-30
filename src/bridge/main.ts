// Long-running process: one rclone per connection behind a single port, routed by /dav/<id>/
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer, request } from "node:http";
import { createServer as tcp, type AddressInfo } from "node:net";
import { join } from "node:path";
import { getStatus, listConnections, setActivity, storageReady, type Activity, type BridgeState, type Connection } from "../lib/connections.ts";
import { decrypt } from "../lib/crypto.ts";
import { dataDir, db, setSetting } from "../lib/db.ts";
import { mustMove, needsWork, prepare } from "./prepare.ts";
import { aliasListing, route } from "./route.ts";
import { explain, RCLONE, remoteOf } from "./remote.ts";
import { stopTransfers, syncTransfers } from "./transfer.ts";
import { pack, say, sayOf, type Say } from "../lib/i18n.ts";

type Bridge = { revision: number; child: ChildProcess; port: number; rc: number; rcPass: string; state: BridgeState;
  message: Say; errorAt: number; exited: Promise<void> };
const bridges = new Map<string, Bridge>();
const retry = new Map<string, { at: number; wait: number }>();
const preparing = new Set<string>(), prepareAfter = new Map<string, number>();
/** Files Nextcloud is sending right now, per connection. */
const receiving = new Map<string, number>();
let stopping = false;

const freePort = () => new Promise<number>((done, fail) => {
  const s = tcp().once("error", fail).listen(0, "127.0.0.1", () => { const { port } = s.address() as AddressInfo; s.close(() => done(port)); });
});

function report(id: string, state: BridgeState, message: Say = "", pending: number | null = null, cache: number | null = null) {
  // Pending uploads are kept when unknown: a stopped bridge may still hold files that Google does not have yet
  db().prepare(`INSERT INTO bridge_status SELECT id, ?, ?, coalesce(?, 0), coalesce(?, 0), ? FROM connections WHERE id = ?
    ON CONFLICT(connection_id) DO UPDATE SET state = excluded.state, message = excluded.message,
    pending = coalesce(?, pending), cache_bytes = coalesce(?, cache_bytes), updated_at = excluded.updated_at`)
    .run(state, pack(message), pending, cache, Date.now(), id, pending, cache);
}

async function start(c: Connection) {
  const [port, rc] = [await freePort(), await freePort()];
  const rcPass = randomBytes(16).toString("hex"), cache = join(dataDir(), "cache", c.id);
  mkdirSync(cache, { recursive: true, mode: 0o700 });
  const target = remoteOf(c);
  if (!target) return report(c.id, "error", say("The Google client is missing."));
  const env: Record<string, string | undefined> = { ...target.env, RCLONE_USER: "nextcloud", RCLONE_PASS: decrypt(c.bridge_password), RCLONE_RC_USER: "bridge", RCLONE_RC_PASS: rcPass };
  const child = spawn(RCLONE, ["serve", "webdav", target.remote, "--config", "",
    "--addr", `127.0.0.1:${port}`, "--baseurl", `/dav/${c.id}`, "--rc", "--rc-addr", `127.0.0.1:${rc}`,
    "--vfs-cache-mode", "full", "--vfs-cache-max-size", `${c.cache_gb}G`, "--vfs-write-back", "2s", "--cache-dir", cache],
    { env: env as NodeJS.ProcessEnv, stdio: ["ignore", "ignore", "pipe"] });
  let gone = () => {};
  const b: Bridge = { revision: c.revision, child, port, rc, rcPass, state: "starting", message: "", errorAt: 0,
    exited: new Promise((r) => (gone = r)) };
  bridges.set(c.id, b);
  report(c.id, "starting");
  child.stderr!.setEncoding("utf8").on("data", (text: string) => {
    for (const line of text.split("\n")) {
      if (!/ERROR|CRITICAL|Fatal/i.test(line) || line.includes("Failed to stat node")) continue;
      console.log(`[${c.name}] ${line.replace(/https?:\/\/\S+/g, "<url>").slice(0, 300)}`);
      const known = explain(line);
      if (known) { b.message = known; b.errorAt = Date.now(); }
    }
  });
  const ended = (why: Say) => {
    gone();
    if (bridges.get(c.id) !== b) return;
    bridges.delete(c.id);
    if (stopping) return;
    const wait = Math.min((retry.get(c.id)?.wait ?? 2_500) * 2, 60_000);
    retry.set(c.id, { at: Date.now() + wait, wait });
    report(c.id, "error", b.message || why);
  };
  child.once("error", () => ended(say("rclone could not be started. Is it installed?")));
  child.once("exit", (code) => ended(say("rclone has ended (code {code}) and is restarting.", { code: String(code) })));
}

async function stop(id: string) {
  const b = bridges.get(id);
  if (!b) return;
  bridges.delete(id);
  b.child.kill("SIGTERM");
  const force = setTimeout(() => b.child.kill("SIGKILL"), 10_000);
  await b.exited;
  clearTimeout(force);
}

async function ask<T>(b: Bridge, command: string) {
  const res = await fetch(`http://127.0.0.1:${b.rc}/${command}`, { method: "POST", signal: AbortSignal.timeout(3_000),
    headers: { Authorization: `Basic ${Buffer.from(`bridge:${b.rcPass}`).toString("base64")}` } });
  if (!res.ok) throw new Error(`rclone answered ${command} with ${res.status}`);
  return (await res.json()) as T;
}

async function activity(id: string, b: Bridge, pending: number): Promise<Activity | null> {
  const incoming = receiving.get(id) ?? 0;
  if (!pending) return incoming ? { receiving: incoming, uploading: 0, left: 0, speed: 0, files: [] } : null;
  const [{ queue }, { transferring }] = await Promise.all([
    ask<{ queue: { name: string; size: number; uploading: boolean }[] }>(b, "vfs/queue"),
    ask<{ transferring?: { name: string; bytes: number; speed: number }[] }>(b, "core/stats")]);
  // rclone also lists files it is reading from Google, so only those in the upload queue count
  const live = new Map((transferring ?? []).map((t) => [t.name, t]));
  const files = queue.map((q) => { const t = q.uploading ? live.get(q.name) : undefined;
    return { name: q.name, size: q.size, sent: Math.min(t?.bytes ?? 0, q.size), uploading: q.uploading, speed: t?.speed ?? 0 }; })
    .sort((x, y) => Number(y.uploading) - Number(x.uploading));
  return { receiving: incoming, uploading: files.filter((f) => f.uploading).length, left: files.reduce((n, f) => n + f.size - f.sent, 0),
    speed: files.reduce((n, f) => n + f.speed, 0), files: files.slice(0, 5).map(({ speed: _, ...f }) => f) };
}

async function poll(id: string, b: Bridge) {
  try {
    const { diskCache: d } = await ask<{ diskCache?: { uploadsInProgress: number; uploadsQueued: number; bytesUsed: number } }>(b, "vfs/stats");
    if (!d) return;
    b.state = "running"; retry.delete(id);
    const recent = Date.now() - b.errorAt < 120_000;
    report(id, recent ? "error" : "running", recent ? b.message : "", d.uploadsInProgress + d.uploadsQueued, d.bytesUsed);
    // Only for display, so a failure here must not mark the bridge as broken
    setActivity(id, await activity(id, b, d.uploadsInProgress + d.uploadsQueued).catch(() => null));
  } catch {
    report(id, b.state === "running" ? "error" : "starting", b.state === "running" ? say("rclone is not responding.") : "");
  }
}

/** The running bridge remembers folder listings, so it has to look again. That works without an interruption. */
async function refresh(id: string) {
  const b = bridges.get(id);
  if (!b) return;
  const res = await fetch(`http://127.0.0.1:${b.rc}/vfs/forget`, { method: "POST", signal: AbortSignal.timeout(5_000),
    headers: { Authorization: `Basic ${Buffer.from(`bridge:${b.rcPass}`).toString("base64")}` } }).catch(() => null);
  if (!res?.ok) await stop(id);
}

/** Runs next to the bridge, except when files have to move. That waits until all uploads are done. */
function arrange(c: Connection) {
  if (preparing.has(c.id) || (prepareAfter.get(c.id) ?? 0) > Date.now() || (mustMove(c) && getStatus(c.id)?.pending)) return;
  preparing.add(c.id);
  void (async () => {
    if (mustMove(c)) await stop(c.id);
    await prepare(c);
    await refresh(c.id);
  })().catch((e) => { prepareAfter.set(c.id, Date.now() + 30_000); console.log(`[${c.name}] prepare: ${e instanceof Error ? e.message : e}`); if (!bridges.has(c.id)) report(c.id, "error", sayOf(e)); })
    .finally(() => { preparing.delete(c.id); });
}

async function sync() {
  const wanted = new Map(listConnections().map((c) => [c.id, c]));
  await Promise.all([...bridges].map(async ([id, b]) => {
    const c = wanted.get(id);
    if (!c || !c.enabled || !storageReady(c) || c.revision !== b.revision) await stop(id);
  }));
  for (const c of wanted.values()) {
    if (!c.enabled || !storageReady(c)) { report(c.id, "stopped"); continue; }
    if (needsWork(c)) arrange(c);
    if (preparing.has(c.id) && mustMove(c)) continue;
    if (!bridges.has(c.id) && (retry.get(c.id)?.at ?? 0) <= Date.now()) await start(c);
  }
  await Promise.all([...bridges].map(([id, b]) => poll(id, b)));
  syncTransfers(refresh);
  setSetting("bridge_heartbeat", String(Date.now()));
}

const server = createServer((req, res) => {
  const to = route(req.url ?? ""), b = to ? bridges.get(to.id) : undefined;
  if (!to || b?.state !== "running") { res.writeHead(to ? 503 : 404, to ? { "Retry-After": "5" } : {}).end(); req.resume(); return; }
  if (req.method === "PUT") {
    receiving.set(to.id, (receiving.get(to.id) ?? 0) + 1);
    res.once("close", () => { const left = receiving.get(to.id)! - 1; if (left) receiving.set(to.id, left); else receiving.delete(to.id); });
  }
  // Host stays as sent: rclone compares it with the Destination header on MOVE and COPY
  const headers = { ...req.headers }, { alias } = to;
  if (alias) {
    const target = String(headers.destination ?? ""), at = target.indexOf(alias.base);
    if (target) {
      const other = at < 0 ? null : route(target.slice(at));
      if (!other) { res.writeHead(403).end(); req.resume(); return; }
      headers.destination = target.slice(0, at) + other.path;
    }
    delete headers["accept-encoding"];
  }
  const up = request({ host: "127.0.0.1", port: b.port, method: req.method, path: to.path, headers }, (r) => {
    r.on("error", () => res.destroy());
    if (!alias || req.method !== "PROPFIND" || r.statusCode !== 207) { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); return; }
    const parts: Buffer[] = [];
    r.on("data", (part: Buffer) => parts.push(part)).on("end", () => {
      const body = Buffer.from(aliasListing(Buffer.concat(parts).toString("utf8"), alias)), { "transfer-encoding": _, ...rest } = r.headers;
      res.writeHead(207, { ...rest, "content-length": body.length }).end(body);
    });
  });
  up.on("error", () => { if (res.headersSent) res.destroy(); else res.writeHead(502).end(); });
  res.on("close", () => { if (!res.writableFinished) up.destroy(); });
  req.pipe(up);
});
server.requestTimeout = 0; // Large files may take longer than Node's default of five minutes
const port = Number(process.env.BRIDGE_PORT || 8090), host = process.env.BRIDGE_HOST || "127.0.0.1";
server.listen(port, host, () => console.log(`Bridge listening on ${host}:${port}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, async () => {
  stopping = true;
  server.close();
  await Promise.all([stopTransfers(), ...[...bridges.keys()].map(stop)]);
  process.exit(0);
});
while (!stopping) {
  await sync().catch((e) => console.error("sync failed:", e));
  await new Promise((r) => setTimeout(r, 2_000));
}
