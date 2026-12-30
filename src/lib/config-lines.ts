import { db } from "./db.ts";
import type { Connection } from "./connections.ts";
import { request, type Admin } from "./nextcloud.ts";
import { dav, fileUrl, list, listTrash, purge, whoami } from "./webdav.ts";
import { AppError, type Key } from "./i18n.ts";

type Value = string | number;
type Line = { key: string; label: Key; value: Value; fits: (v: Value) => boolean };
export type CheckedLine = { label: Key; code: string; state: "unknown" | "missing" | "other" | "set" };

/** Nextcloud reads "minimum, maximum" in days and raises the maximum to the minimum if that is larger. */
const keepsAWeek = (v: Value) => {
  const [min = "", max = ""] = String(v).split(",").map((p) => p.trim());
  return /^\d+$/.test(max) && Number(max) <= 7 && (min === "auto" || (/^\d+$/.test(min) && Number(min) <= 7));
};
const small = (v: Value) => Number(v) > 0 && Number(v) <= 1024;

const LINES: Record<"files" | "space", Line[]> = {
  // 0 means no limit
  files: [{ key: "davstorage.request_timeout", label: "Time limit", value: 3600, fits: (v) => Number(v) >= 3600 || String(v) === "0" }],
  space: [
    { key: "trashbin_retention_obligation", label: "Trash", value: "auto, 7", fits: keepsAWeek },
    { key: "versions_retention_obligation", label: "Versions", value: "auto, 7", fits: keepsAWeek },
    { key: "preview_max_x", label: "Preview width", value: 1024, fits: small },
    { key: "preview_max_y", label: "Preview height", value: 1024, fits: small }],
};
const KEYS = Object.values(LINES).flat().map((l) => l.key);
const php = (key: string, v: Value) => `'${key}' => ${typeof v === "number" ? v : `'${v}'`},`;

/** The lines with what the last check found. A line with another fitting value counts as set and shows that value. */
export function configLines(c: Connection) {
  const found = c.config_values ? (JSON.parse(c.config_values) as Record<string, Value>) : null;
  const check = (l: Line): CheckedLine & { current?: string } => {
    const now = found?.[l.key], base = { label: l.label, code: php(l.key, l.value) };
    if (!found) return { ...base, state: "unknown" };
    if (now === undefined) return { ...base, state: "missing" };
    return l.fits(now) ? { ...base, code: php(l.key, now), state: "set" } : { ...base, state: "other", current: String(now) };
  };
  const files = LINES.files.map(check), space = LINES.space.map(check), all = [...files, ...space];
  return { files, space, total: all.length, set: all.filter((l) => l.state === "set").length, checkedAt: c.config_checked_at };
}

/** Only the values this app asks for. The rest of the report is not kept. */
export function parseReport(report: string): Record<string, Value> {
  const json = /Configuration \(config\/config\.php\)[\s\S]*?```\s*\n([\s\S]*?)\n```/.exec(report)?.[1];
  let config: Record<string, unknown> | null = null;
  try { config = json ? JSON.parse(json) : null; } catch { /* Reported below */ }
  if (!config) throw new AppError("The system report of Nextcloud contains no readable configuration.");
  return Object.fromEntries(KEYS.flatMap((k) => { const v = config[k]; return typeof v === "string" || typeof v === "number" ? [[k, v]] : []; }));
}

const FOLDER = "System information";

/**
 * Nextcloud has no address for reading config.php. Its bundled Support app writes a report with it into the files of the
 * administrator and shares that by link, so the report is removed again right after reading, also from the trash.
 */
async function readConfig(c: Connection, admin: Admin) {
  const user = await whoami(c, admin);
  if (!user) throw new AppError("Nextcloud rejects the login. With two-factor authentication, please use an app password.");
  const own = { ...c, nextcloud_user: user };
  const before = await list(own, admin, FOLDER), trashed = await listTrash(own, admin).catch(() => null);
  const { res } = await request(c, admin, "POST", "/index.php/apps/support/generateSystemReport", undefined, 120_000).catch(() => {
    throw new AppError("Nextcloud did not finish the system report in time. If it still appears, it is in the folder “{folder}” of the administrator and can be deleted.", { folder: FOLDER });
  });
  if (res.status === 401 || res.status === 403) throw new AppError("This account may not create the system report. Please enter an administrator.");
  if (res.status === 404) throw new AppError("The “Support” app is not enabled in this Nextcloud. Please enable it under Apps and check again.");
  // Without permission to share by link Nextcloud reports an error, but the file is there
  const after = (await list(own, admin, FOLDER)) ?? [], known = new Set(before?.map((e) => e.path));
  const made = after.filter((e) => !e.dir && !known.has(e.path) && e.path.endsWith(".md"));
  if (!made.length) throw new AppError("Nextcloud did not create a system report (status {status}).", { status: res.status });
  if (made.length > 1) throw new AppError("Several reports have just appeared in the folder “{folder}”. Please clean up there and check again.", { folder: FOLDER });
  const report = made[0]!.path;
  let text: string;
  try {
    const got = await dav(own, admin, "GET", fileUrl(own, report));
    if (got.status !== 200) throw new AppError("Nextcloud does not return the system report (status {status}).", { status: got.status });
    text = got.text;
  } finally {
    await discard(own, admin, before === null && after.length === 1 ? FOLDER : report, trashed && new Set(trashed.map((t) => t.href)));
  }
  return parseReport(text);
}

async function discard(own: Connection, admin: Admin, path: string, trashed: Set<string> | null) {
  const { status } = await dav(own, admin, "DELETE", fileUrl(own, path));
  if (status !== 204 && status !== 404) throw new AppError("The system report could not be deleted again. Please delete “{path}” in the files of the administrator.", { path });
  if (!trashed) return; // No trash, so it is gone already
  for (const t of await listTrash(own, admin)) if (!trashed.has(t.href) && t.from === path) await purge(own, admin, t.href);
}

/** config.php belongs to the whole Nextcloud, so all its connections get the result. */
export async function checkConfig(c: Connection, admin: Admin) {
  const values = await readConfig(c, admin);
  db().prepare("UPDATE connections SET config_values = ?, config_checked_at = ? WHERE nextcloud_url = ?").run(JSON.stringify(values), Date.now(), c.nextcloud_url);
}
