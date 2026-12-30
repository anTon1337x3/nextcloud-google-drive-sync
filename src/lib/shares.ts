import { randomBytes } from "node:crypto";
import { pendingFolders, type Connection } from "./connections.ts";
import { list, ocsCall, type Login } from "./webdav.ts";
import { AppError, say, type Say } from "./i18n.ts";

/** Moved files are new files to Nextcloud, so their shares have to be created again. */
export type Share = { id: string; type: 0 | 1 | 3; with: string; path: string; permissions: number; expires: string; label: string; note: string;
  hide: boolean; attributes: string; token: string; password: boolean;
  /** The old link gave up its address, so the new one can take it. */
  handed?: boolean; done?: boolean; url?: string; moved?: boolean; newPassword?: string; why?: Say };
export type SharePlan = { items: Share[]; skipped: { path: string; kind: Say }[]; /** Value to restore, null if unchanged. */ setting?: string | null };

const API = "apps/files_sharing/api/v1/shares";
const SETTING = "apps/provisioning_api/api/v1/config/apps/core/shareapi_allow_custom_tokens";
const KINDS: Record<number, Say> = { 4: say("by email"), 6: say("to another Nextcloud"), 7: say("to a team"), 10: say("in a Talk room") };

export async function planShares(c: Connection, l: Login): Promise<SharePlan> {
  const { code, data } = await ocsCall(c, l, "GET", `${API}?reshares=true`);
  if (code === 404 || code === 998) return { items: [], skipped: [] }; // Sharing is switched off
  if (code !== 200 || !Array.isArray(data)) throw new AppError("Nextcloud does not return the shares.");
  const plan: SharePlan = { items: [], skipped: [] }, folders = pendingFolders(c).map((f) => f.path);
  for (const s of data) {
    const path = String(s.path ?? "");
    if (s.uid_file_owner !== c.nextcloud_user || !folders.some((p) => p === "/" || `${path}/`.startsWith(`${p}/`))) continue;
    if (s.uid_owner !== c.nextcloud_user) plan.skipped.push({ path, kind: say("passed on by {name}", { name: String(s.displayname_owner || s.uid_owner) }) });
    else if (![0, 1, 3].includes(s.share_type)) plan.skipped.push({ path, kind: KINDS[s.share_type] ?? say("special share") });
    else plan.items.push({ id: String(s.id), type: s.share_type, with: s.share_type === 3 ? "" : String(s.share_with), path, permissions: Number(s.permissions),
      expires: String(s.expiration ?? "").slice(0, 10), label: String(s.label ?? ""), note: String(s.note ?? ""), hide: Boolean(s.hide_download),
      attributes: typeof s.attributes === "string" ? s.attributes : "", token: String(s.token ?? ""), password: Boolean(s.share_type === 3 && (s.password || s.share_with)) });
  }
  return plan;
}

/** Links only keep their address if Nextcloud allows chosen addresses. Off by default, so it is allowed for this moment. */
export async function allowAddresses(c: Connection, admin: Login, plan: SharePlan) {
  if (!plan.items.some((s) => s.type === 3 && !s.done)) return;
  const now = await ocsCall(c, admin, "GET", SETTING);
  if (now.code === 401 || now.code === 997) throw new AppError("Nextcloud rejects the login of the administrator.");
  const value = String(now.data?.data ?? "");
  if (now.code !== 200 || ["yes", "1", "true"].includes(value)) return;
  if ((await ocsCall(c, admin, "POST", SETTING, { value: "yes" })).code === 200) plan.setting = value;
}
export async function resetAddresses(c: Connection, admin: Login, plan: SharePlan) {
  if (plan.setting === undefined || plan.setting === null) return;
  const { code } = plan.setting ? await ocsCall(c, admin, "POST", SETTING, { value: plan.setting }) : await ocsCall(c, admin, "DELETE", SETTING);
  if (code === 200) plan.setting = null;
}

export async function handOver(c: Connection, l: Login, plan: SharePlan) {
  for (const s of plan.items) if (s.type === 3 && s.token && !s.handed)
    s.handed = (await ocsCall(c, l, "PUT", `${API}/${s.id}`, { token: `${s.token}-old` })).code === 200;
}
export async function takeBack(c: Connection, l: Login, plan: SharePlan) {
  let lost = 0;
  for (const s of plan.items) if (s.type === 3 && s.handed && !s.done) {
    if ((await ocsCall(c, l, "PUT", `${API}/${s.id}`, { token: s.token })).code === 200) s.handed = false; else lost++;
  }
  if (lost) throw new AppError("{count} share links did not get their old address back.", { count: lost });
}

/** Can be repeated: finished shares are skipped, `save` runs after each one. */
export async function recreate(c: Connection, l: Login, plan: SharePlan, save: () => void) {
  const { data } = await ocsCall(c, l, "GET", API);
  const existing = new Set((Array.isArray(data) ? data : []).filter((x) => !plan.items.some((s) => s.id === String(x.id))).map((x) => `${x.share_type}:${x.path}:${x.share_type === 3 ? x.token : x.share_with}`));
  // Right after mounting, Nextcloud 27 creates the first share but answers 404, unless it has read the folder before
  const folders = new Set(plan.items.filter((x) => !x.done).map((s) => s.path.split("/").slice(1, -1).join("/")));
  for (const f of folders) await list(c, l, f).catch(() => null);
  /** A share that exists although creating it seemed to fail. Without this, a repeated attempt would add a second link. */
  const created = async (s: (typeof plan.items)[number]) => {
    const all = (await ocsCall(c, l, "GET", API)).data;
    return (Array.isArray(all) ? all : []).find((x) => x.path === s.path && x.share_type === s.type && !plan.items.some((i) => i.id === String(x.id) || (i.url && i.url === x.url))
      && (s.type === 3 ? (x.label ?? "") === (s.label ?? "") : x.share_with === s.with));
  };
  for (const s of plan.items.filter((x) => !x.done)) {
    const failed = Boolean(s.why);
    s.why = undefined;
    if (existing.has(`${s.type}:${s.path}:${s.type === 3 ? s.token : s.with}`)) { s.done = true; save(); continue; }
    // With the old share still there, recipients would see "Name (2)"
    if (s.type !== 3) await ocsCall(c, l, "DELETE", `${API}/${s.id}`);
    // A protected link never comes back open. Nextcloud does not reveal the old password.
    const password = s.password ? s.newPassword ?? `${randomBytes(9).toString("base64url")}-Qz7` : undefined;
    const known = failed ? await created(s) : undefined;
    const made: { code: number; message: Say; data?: any } = known ? { code: 200, message: "", data: known } : await ocsCall(c, l, "POST", API, { path: s.path, shareType: String(s.type), shareWith: s.with || undefined, permissions: String(s.permissions),
      expireDate: s.expires || undefined, label: s.label || undefined, note: s.note || undefined, attributes: s.attributes || undefined, password, sendMail: "false" });
    if (made.code !== 200 || !made.data?.id) { const hit = await created(s); if (hit) Object.assign(made, { code: 200, data: hit }); }
    // The found link may have been made with another password
    if (known && password && (await ocsCall(c, l, "PUT", `${API}/${known.id}`, { password })).code !== 200) Object.assign(made, { code: 0, message: say("The password could not be set.") });
    if (made.code !== 200 || !made.data?.id) { s.why = made.message || `Status ${made.code}`; save(); continue; }
    s.newPassword = password;
    if (s.type === 3) {
      const id = made.data.id;
      if (s.hide) await ocsCall(c, l, "PUT", `${API}/${id}`, { hideDownload: "true" });
      s.moved = !(s.handed && (await ocsCall(c, l, "PUT", `${API}/${id}`, { token: s.token })).code === 200);
      s.url = s.moved ? String(made.data.url ?? "") : `${String(made.data.url ?? "").replace(/[^/]*$/, "")}${s.token}`;
      await ocsCall(c, l, "DELETE", `${API}/${s.id}`);
    }
    s.done = true;
    save();
  }
}
