import { randomBytes } from "node:crypto";
import { decrypt, encrypt } from "./crypto.ts";
import { db, getSetting } from "./db.ts";
import { say, type Say } from "./i18n.ts";

export type Connection = {
  id: string; name: string; nextcloud_url: string; nextcloud_user: string;
  storage: "gdrive" | "local"; client_id: string | null; client_secret: string | null; refresh_token: string | null;
  google_account: string | null; folder_id: string | null; bridge_password: string; cache_gb: number;
  enabled: number; revision: number; created_at: number; customer_id: string | null;
  folders: Folder[]; /** Older connections: the folder whose files still lie at the top of the Google folder. */ root_folder: string | null;
  /** What the last check found in config.php, as JSON. */ config_values: string | null; config_checked_at: number | null;
};
/** A folder in Nextcloud, "/" for everything. Ready once the bridge has created it at Google. */
export type Folder = { path: string; mount_id: number | null; ready: number };
export type BridgeState = "running" | "starting" | "error" | "stopped";
export type Status = { state: BridgeState; message: string; pending: number; cache_bytes: number; updated_at: number };

/** The bridge process reports every 2 s. Older reports mean that it is not running. */
const STALE_MS = 15_000;

type Row = Omit<Connection, "folders">;
const withFolders = (row: Row): Connection => ({ ...row,
  folders: db().prepare("SELECT path, mount_id, ready FROM folders WHERE connection_id = ? ORDER BY path COLLATE NOCASE").all(row.id) as unknown as Folder[] });

export const listConnections = () =>
  (db().prepare("SELECT * FROM connections ORDER BY name COLLATE NOCASE").all() as unknown as Row[]).map(withFolders);

export const connectionsOf = (customer: string) =>
  (db().prepare("SELECT * FROM connections WHERE customer_id = ? ORDER BY name COLLATE NOCASE").all(customer) as unknown as Row[]).map(withFolders);

export function getConnection(id: string) {
  const row = db().prepare("SELECT * FROM connections WHERE id = ?").get(id) as unknown as Row | undefined;
  return row && withFolders(row);
}

/** Folders that Nextcloud does not get from the bridge yet. */
export const pendingFolders = (c: Connection) => c.folders.filter((f) => !f.mount_id);
export const mountedFolders = (c: Connection) => c.folders.filter((f) => f.mount_id);
export const fullyMounted = (c: Connection) => c.folders.length > 0 && !pendingFolders(c).length;
/** Folder name for people. */
export const folderName = (path: string): Say => path === "/" ? say("all files") : path.slice(1);

export const setMount = (id: string, path: string, mountId: number | null) =>
  db().prepare("UPDATE folders SET mount_id = ? WHERE connection_id = ? AND path = ?").run(mountId, id, path);
export const setReady = (id: string, path: string) => db().prepare("UPDATE folders SET ready = 1 WHERE connection_id = ? AND path = ?").run(id, path);
export const setRootFolder = (id: string, value: string | null) => db().prepare("UPDATE connections SET root_folder = ? WHERE id = ?").run(value, id);
export function replaceFolders(id: string, paths: string[]) {
  const d = db(), old = getConnection(id)?.folders ?? [];
  for (const f of old) if (!paths.includes(f.path)) d.prepare("DELETE FROM folders WHERE connection_id = ? AND path = ?").run(id, f.path);
  for (const p of paths) d.prepare("INSERT OR IGNORE INTO folders (connection_id, path) VALUES (?, ?)").run(id, p);
}

export const storageReady = (c: Connection) => c.storage === "local" || Boolean(c.refresh_token && c.folder_id);

export function bridgeAlive() {
  return Date.now() - Number(getSetting("bridge_heartbeat") || 0) < STALE_MS;
}

export function getStatus(id: string): Status | null {
  return (db().prepare("SELECT * FROM bridge_status WHERE connection_id = ?").get(id) as unknown as Status) ?? null;
}

/** What moves right now: files coming in from Nextcloud and files on their way to Google. */
export type Activity = { receiving: number; uploading: number; /** Bytes Google does not have yet. */ left: number; /** Bytes per second. */ speed: number;
  /** The first few, uploading ones first. */ files: { name: string; size: number; sent: number; uploading: boolean }[] };

/** A row exists only while something moves. */
export function setActivity(id: string, a: Activity | null) {
  if (!a) return void db().prepare("DELETE FROM activity WHERE connection_id = ?").run(id);
  db().prepare(`INSERT INTO activity SELECT id, ?, ? FROM connections WHERE id = ?
    ON CONFLICT(connection_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`).run(JSON.stringify(a), Date.now(), id);
}
export function getActivity(id: string): Activity | null {
  const row = db().prepare("SELECT data FROM activity WHERE connection_id = ? AND updated_at > ?").get(id, Date.now() - STALE_MS) as { data: string } | undefined;
  return row ? JSON.parse(row.data) as Activity : null;
}

export function createConnection(input: Pick<Connection, "name" | "nextcloud_url" | "nextcloud_user" | "storage"> & { folders: string[] }) {
  const id = randomBytes(8).toString("hex");
  db().prepare(`INSERT INTO connections (id, name, nextcloud_url, nextcloud_user, mount_point, storage, bridge_password, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, input.name, input.nextcloud_url, input.nextcloud_user, input.folders[0]!, input.storage,
      encrypt(randomBytes(24).toString("base64url")), Date.now());
  replaceFolders(id, input.folders);
  return id;
}

type Editable = Partial<Omit<Connection, "id" | "revision" | "created_at" | "customer_id" | "folders" | "root_folder" | "config_values" | "config_checked_at">>;
const COLUMNS = new Set(["name", "nextcloud_url", "nextcloud_user", "client_id", "client_secret", "refresh_token",
  "google_account", "folder_id", "cache_gb", "enabled"]);
/** Only these change how rclone runs, so only these restart it. */
const RESTART = ["client_id", "client_secret", "refresh_token", "folder_id", "cache_gb", "enabled"];

export function updateConnection(id: string, patch: Editable) {
  const keys = Object.keys(patch).filter((k) => COLUMNS.has(k));
  if (!keys.length) return;
  const bump = keys.some((k) => RESTART.includes(k)) ? ", revision = revision + 1" : "";
  db().prepare(`UPDATE connections SET ${keys.map((k) => `${k} = ?`).join(", ")}${bump} WHERE id = ?`)
    .run(...keys.map((k) => (patch as Record<string, string | number | null>)[k] ?? null), id);
}

export const deleteConnection = (id: string) => db().prepare("DELETE FROM connections WHERE id = ?").run(id);

/** Every connection has its own Google client. */
export const googleClient = (c: Connection) => c.client_id && c.client_secret ? { id: c.client_id, secret: decrypt(c.client_secret) } : null;

export function bridgeAddress(c: Connection, folder = "/") {
  const base = new URL(process.env.BRIDGE_PUBLIC_URL || "http://localhost:8090");
  const path = folder === "/" || folder === c.root_folder?.replace(/^!/, "") ? "" : folder;
  // Nextcloud versions disagree about encoding this path, so it only has plain characters. The bridge translates it.
  // The reverse proxy only makes /dav/ public.
  const root = path ? `/dav/folder/${c.id}/${Buffer.from(path.slice(1)).toString("base64url")}` : `/dav/${c.id}`;
  return { url: `${base.origin}${root}`, host: base.host, root, secure: base.protocol === "https:",
    user: "nextcloud", password: decrypt(c.bridge_password) };
}
