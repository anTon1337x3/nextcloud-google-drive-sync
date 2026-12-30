import type { Connection } from "./connections.ts";
import { AppError } from "./i18n.ts";

/** Enough to talk to Nextcloud, also before there is a connection. */
export type Account = Pick<Connection, "nextcloud_url" | "nextcloud_user">;
export type Login = { user: string; password: string };
export type Entry = { path: string; dir: boolean; etag: string; size: number; foreign: boolean; encrypted: boolean };
export type Trashed = { href: string; from: string };
export class LoginRejected extends AppError {}

const PROPS = (names: string) => `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:nc="http://nextcloud.org/ns"><d:prop>${names}</d:prop></d:propfind>`;
const encode = (path: string) => path.split("/").map(encodeURIComponent).join("/");
const unescape = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
  hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[name] ?? all);
const tag = (xml: string, name: string) => unescape(new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? "");

export const authHeader = (l: Login) => `Basic ${Buffer.from(`${l.user}:${l.password}`).toString("base64")}`;

export async function dav(c: Account, l: Login, method: string, path: string, headers: Record<string, string> = {}, body?: string) {
  const res = await fetch(`${c.nextcloud_url}/remote.php/dav${path}`, { method, body, redirect: "manual", signal: AbortSignal.timeout(300_000),
    headers: { Authorization: authHeader(l), ...headers } });
  const text = await res.text();
  if (res.status === 401) throw new LoginRejected("Nextcloud no longer accepts the login. Please log in again.");
  return { status: res.status, text };
}
function responses(xml: string) {
  return xml.split("<d:response>").slice(1).map((r) => ({ xml: r, href: decodeURIComponent(tag(r, "d:href")) }));
}
const under = (c: Account, area: string) => `${new URL(c.nextcloud_url).pathname.replace(/\/$/, "")}/remote.php/dav${area}`;

const root = (c: Account) => `/files/${c.nextcloud_user}`;
export const fileUrl = (c: Account, path: string) => encode(`${root(c)}${path ? `/${path}` : ""}`);

/** Direct children of a folder. Null if the folder does not exist. */
export async function list(c: Account, l: Login, path = ""): Promise<Entry[] | null> {
  const { status, text } = await dav(c, l, "PROPFIND", `${fileUrl(c, path)}/`, { Depth: "1", "Content-Type": "application/xml" },
    PROPS("<d:getetag/><d:getcontentlength/><d:resourcetype/><nc:mount-type/><nc:is-encrypted/>"));
  if (status === 404) return null;
  if (status !== 207) throw new AppError("Nextcloud does not return the folder “{folder}” (status {status}).", { folder: path || "/", status });
  const base = `${under(c, root(c))}/`;
  return responses(text).map(({ xml, href }) => {
    if (!`${href}/`.startsWith(base)) throw new AppError("Nextcloud answers with an unexpected path.");
    return { path: href.slice(base.length).replace(/\/$/, ""), dir: /<d:collection\s*\/>/.test(xml), etag: tag(xml, "d:getetag"),
      size: Number(tag(xml, "d:getcontentlength")), foreign: tag(xml, "nc:mount-type") !== "", encrypted: tag(xml, "nc:is-encrypted") === "1" };
  }).filter((e) => e.path !== path);
}

/** Whether the folder itself comes from somewhere else, for example a storage mounted by hand. */
export async function isForeign(c: Account, l: Login, path: string) {
  const { status, text } = await dav(c, l, "PROPFIND", `${fileUrl(c, path)}/`, { Depth: "0", "Content-Type": "application/xml" }, PROPS("<nc:mount-type/>"));
  return status === 207 && tag(text, "nc:mount-type") !== "";
}

export async function listTrash(c: Account, l: Login): Promise<Trashed[]> {
  const { status, text } = await dav(c, l, "PROPFIND", `/trashbin/${encodeURIComponent(c.nextcloud_user)}/trash/`, { Depth: "1", "Content-Type": "application/xml" },
    PROPS("<nc:trashbin-original-location/>"));
  if (status !== 207) throw new AppError("The trash of this Nextcloud is turned off. Without it there is no switch, because there would be no way back.");
  const base = under(c, `/trashbin/${c.nextcloud_user}/trash/`);
  return responses(text).filter((r) => r.href.startsWith(base) && r.href.length > base.length)
    .map((r) => ({ href: r.href.slice(base.length).replace(/\/$/, ""), from: tag(r.xml, "nc:trashbin-original-location") }));
}
const trashUrl = (c: Account, item: string) => `/trashbin/${encodeURIComponent(c.nextcloud_user)}/trash/${encodeURIComponent(item)}`;

export async function purge(c: Account, l: Login, item: string) {
  const { status } = await dav(c, l, "DELETE", trashUrl(c, item));
  if (status !== 204 && status !== 404) throw new AppError("Nextcloud does not delete “{item}” from the trash (status {status}).", { item, status });
}
export async function restore(c: Account, l: Login, item: string) {
  const target = `${c.nextcloud_url}/remote.php/dav/trashbin/${encodeURIComponent(c.nextcloud_user)}/restore/${encodeURIComponent(item)}`;
  const { status } = await dav(c, l, "MOVE", trashUrl(c, item), { Destination: target });
  if (status !== 201 && status !== 204) throw new AppError("“{item}” could not be restored from the trash (status {status}).", { item, status });
}

export async function ocsCall(c: Account, l: Login, method: string, path: string, form?: Record<string, string | undefined>) {
  const res = await fetch(`${c.nextcloud_url}/ocs/v2.php/${path}${path.includes("?") ? "&" : "?"}format=json`, { method, redirect: "manual",
    signal: AbortSignal.timeout(60_000), headers: { Authorization: authHeader(l), "OCS-APIRequest": "true" },
    body: form ? new URLSearchParams(Object.entries(form).filter((e): e is [string, string] => e[1] !== undefined)) : undefined });
  const ocs = ((await res.json().catch(() => null)) as { ocs?: { meta?: { statuscode?: number; message?: string }; data?: any } } | null)?.ocs;
  return { code: ocs?.meta?.statuscode ?? res.status, message: ocs?.meta?.message ?? "", data: ocs?.data };
}
export const whoami = async (c: Account, l: Login) => String((await ocsCall(c, l, "GET", "cloud/user")).data?.id ?? "");
export const revoke = (c: Account, l: Login) => ocsCall(c, l, "DELETE", "core/apppassword").catch(() => null);

/** Nextcloud's own login page issues an app password, so the customer's password never reaches this app. */
export async function beginLogin(c: Account) {
  const res = await fetch(`${c.nextcloud_url}/index.php/login/v2`, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { "User-Agent": "Nextcloud Google Drive Sync" } });
  const data = (await res.json().catch(() => null)) as { poll?: { token?: string }; login?: string } | null;
  if (!data?.poll?.token || !data.login) throw new AppError("Nextcloud did not return a login page.");
  if (new URL(data.login).origin !== new URL(c.nextcloud_url).origin) throw new AppError("Nextcloud points to another address for the login. Please check “overwrite.cli.url” there.");
  return { token: data.poll.token, url: data.login };
}
export async function finishLogin(c: Account, token: string): Promise<Login | null> {
  const res = await fetch(`${c.nextcloud_url}/index.php/login/v2/poll`, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(15_000), body: new URLSearchParams({ token }) });
  const data = res.ok ? ((await res.json().catch(() => null)) as { loginName?: string; appPassword?: string } | null) : null;
  return data?.loginName && data.appPassword ? { user: data.loginName, password: data.appPassword } : null;
}
