import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const dataDir = () => resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data");

const holder = globalThis as unknown as { bridgeDb?: DatabaseSync };

/** Shared by the web app and the bridge process, hence WAL and a busy timeout. */
/**
 * There used to be one folder per connection, with its files at the top of the Google folder. Now every folder has its own
 * path there, as in Nextcloud. root_folder marks files that still have to move; the bridge does that.
 */
function splitFolders(d: DatabaseSync) {
  if (d.prepare("SELECT 1 FROM settings WHERE key = 'folders_split'").get()) return;
  d.exec(`INSERT OR IGNORE INTO folders (connection_id, path, mount_id, ready) SELECT id, mount_point, mount_id, mount_point = '/' OR mount_id IS NOT NULL FROM connections;
    UPDATE connections SET root_folder = mount_point WHERE mount_point <> '/';
    INSERT INTO settings VALUES ('folders_split', '1');`);
  const rows = d.prepare("SELECT t.connection_id id, t.snapshot, c.mount_point path FROM transfers t JOIN connections c ON c.id = t.connection_id WHERE t.snapshot IS NOT NULL AND c.mount_point <> '/'").all() as { id: string; snapshot: string; path: string }[];
  for (const r of rows) d.prepare("UPDATE transfers SET snapshot = ? WHERE connection_id = ?")
    .run(JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(r.snapshot)).map(([p, etag]) => [`${r.path.slice(1)}/${p}`, etag]))), r.id);
}

export function db() {
  if (holder.bridgeDb) return holder.bridgeDb;
  mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
  const d = new DatabaseSync(join(dataDir(), "bridge.sqlite"));
  d.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS connections (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      nextcloud_url TEXT NOT NULL,
      nextcloud_user TEXT NOT NULL,
      mount_point TEXT NOT NULL,
      storage TEXT NOT NULL DEFAULT 'gdrive',
      client_id TEXT,
      client_secret TEXT,
      refresh_token TEXT,
      google_account TEXT,
      folder_id TEXT,
      bridge_password TEXT NOT NULL,
      cache_gb INTEGER NOT NULL DEFAULT 5,
      enabled INTEGER NOT NULL DEFAULT 1,
      mount_id INTEGER,
      revision INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      blocked INTEGER NOT NULL DEFAULT 0,
      session_version INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      last_login INTEGER
    );
    CREATE TABLE IF NOT EXISTS invites (
      token_hash TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS transfers (
      connection_id TEXT PRIMARY KEY REFERENCES connections(id) ON DELETE CASCADE,
      state TEXT NOT NULL DEFAULT 'waiting',
      login_token TEXT,
      credentials TEXT,
      files INTEGER NOT NULL DEFAULT 0,
      bytes INTEGER NOT NULL DEFAULT 0,
      done_files INTEGER NOT NULL DEFAULT 0,
      done_bytes INTEGER NOT NULL DEFAULT 0,
      shares INTEGER NOT NULL DEFAULT 0,
      message TEXT NOT NULL DEFAULT '',
      snapshot TEXT,
      trash TEXT,
      share_plan TEXT,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS folders (
      connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
      path TEXT NOT NULL,
      mount_id INTEGER,
      ready INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (connection_id, path)
    );
    CREATE TABLE IF NOT EXISTS lookups (
      connection_id TEXT PRIMARY KEY REFERENCES connections(id) ON DELETE CASCADE,
      login_token TEXT,
      credentials TEXT,
      message TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS drafts (
      id TEXT PRIMARY KEY,
      nextcloud_url TEXT NOT NULL,
      nextcloud_user TEXT NOT NULL DEFAULT '',
      login_token TEXT,
      credentials TEXT,
      message TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS bridge_status (
      connection_id TEXT PRIMARY KEY REFERENCES connections(id) ON DELETE CASCADE,
      state TEXT NOT NULL,
      message TEXT NOT NULL DEFAULT '',
      pending INTEGER NOT NULL DEFAULT 0,
      cache_bytes INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS activity (
      connection_id TEXT PRIMARY KEY REFERENCES connections(id) ON DELETE CASCADE,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  for (const [table, column, type] of [["connections", "customer_id", "TEXT REFERENCES customers(id) ON DELETE SET NULL"], ["transfers", "share_plan", "TEXT"], ["connections", "root_folder", "TEXT"], ["transfers", "largest", "INTEGER NOT NULL DEFAULT 0"],
    ["connections", "config_values", "TEXT"], ["connections", "config_checked_at", "INTEGER"]] as const) {
    const has = () => d.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name = ?").get(table, column);
    // Web app and bridge may start together; whoever comes second finds the column already there
    if (!has()) try { d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`); } catch (e) { if (!has()) throw e; }
  }
  if (!d.prepare("SELECT 1 FROM settings WHERE key = 'folders_split'").get()) {
    d.exec("BEGIN IMMEDIATE");
    try { splitFolders(d); d.exec("COMMIT"); } catch (e) { d.exec("ROLLBACK"); throw e; }
  }
  // There used to be one Google client for all connections. Those that relied on it get their own copy.
  if (d.prepare("SELECT 1 FROM settings WHERE key IN ('google_client_id', 'google_client_secret')").get()) d.exec(`
    BEGIN IMMEDIATE;
    UPDATE connections SET client_id = (SELECT value FROM settings WHERE key = 'google_client_id'), client_secret = (SELECT value FROM settings WHERE key = 'google_client_secret')
      WHERE storage = 'gdrive' AND (coalesce(client_id, '') = '' OR coalesce(client_secret, '') = '')
      AND (SELECT count(*) FROM settings WHERE key IN ('google_client_id', 'google_client_secret') AND value <> '') = 2;
    DELETE FROM settings WHERE key IN ('google_client_id', 'google_client_secret');
    COMMIT;`);
  return (holder.bridgeDb = d);
}

export function getSetting(key: string) {
  return (db().prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? "";
}

export function setSetting(key: string, value: string) {
  db().prepare("INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}
