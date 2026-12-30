import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { googleClient, type Connection } from "../lib/connections.ts";
import { decrypt } from "../lib/crypto.ts";
import { dataDir } from "../lib/db.ts";

export type Env = Record<string, string | undefined>;
export const RCLONE = process.env.RCLONE_BIN || "rclone";

/** Address of a path at the target. */
export const at = (t: { remote: string }, path: string) => path ? `${t.remote}${t.remote.endsWith(":") ? "" : "/"}${path}` : t.remote;

export function rclone(args: string[], env: Env, signal: AbortSignal, input = "") {
  return new Promise<{ code: number; out: string; err: string }>((done, fail) => {
    const child: ChildProcess = spawn(RCLONE, [...args, "--config", ""], { env: env as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"], signal, killSignal: "SIGTERM" });
    let out = "", err = "";
    child.stdout!.setEncoding("utf8").on("data", (d) => (out += d));
    child.stderr!.setEncoding("utf8").on("data", (d) => (err = (err + d).slice(-20_000)));
    child.once("error", fail).once("close", (code) => done({ code: code ?? 1, out, err }));
    child.stdin!.on("error", () => {}).end(input);
  });
}

/** Storage behind a connection. Secrets go through the environment: not visible in the process list, never in a config file. */
export function remoteOf(c: Connection): { remote: string; env: Env } | null {
  const env: Env = { PATH: process.env.PATH, HOME: process.env.HOME };
  if (c.storage === "local") {
    const remote = join(dataDir(), "standin", c.id);
    mkdirSync(remote, { recursive: true });
    return { remote, env };
  }
  const client = googleClient(c);
  if (!client) return null;
  return { remote: "gdrive:", env: { ...env, RCLONE_CONFIG_GDRIVE_TYPE: "drive", RCLONE_CONFIG_GDRIVE_SCOPE: "drive.file",
    RCLONE_CONFIG_GDRIVE_CLIENT_ID: client.id, RCLONE_CONFIG_GDRIVE_CLIENT_SECRET: client.secret,
    RCLONE_CONFIG_GDRIVE_ROOT_FOLDER_ID: c.folder_id!,
    RCLONE_CONFIG_GDRIVE_TOKEN: JSON.stringify({ access_token: "", token_type: "Bearer",
      refresh_token: decrypt(c.refresh_token!), expiry: "2000-01-01T00:00:00Z" }) } };
}

export function explain(line: string) {
  if (/invalid_grant|token expired|couldn't fetch token/i.test(line)) return "Die Google-Freigabe ist abgelaufen. Bitte Google neu verbinden.";
  if (/storageQuotaExceeded|quota.*exceeded.*storage/i.test(line)) return "Der Speicher bei Google ist voll. Neue Dateien warten auf der Brücke.";
  if (/rateLimitExceeded/i.test(line)) return "Google bremst gerade. Die Uploads werden automatisch wiederholt.";
  if (/no space left/i.test(line)) return "Der Zwischenspeicher der Brücke ist voll.";
  return "";
}
