import { bridgeAddress, type Connection } from "./connections.ts";
import { AppError } from "./i18n.ts";

export type Admin = { user: string; password: string };

export function normalizeUrl(input: string) {
  const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  const local = ["localhost", "127.0.0.1"].includes(url.hostname) || url.hostname.endsWith(".test");
  if (url.protocol !== "https:" && !local) throw new AppError("The Nextcloud address must start with https://.");
  if (url.username || url.password) throw new AppError("Please enter the address without credentials.");
  return (url.origin + url.pathname).replace(/\/(index\.php.*)?$/, "");
}

export async function checkNextcloud(base: string) {
  const res = await fetch(`${base}/status.php`, { redirect: "manual", signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (res && res.status >= 300 && res.status < 400) throw new AppError("The address redirects. Please enter the final Nextcloud address.");
  const data = (await res?.json().catch(() => null)) as { installed?: boolean; versionstring?: string } | null;
  if (!data?.installed) throw new AppError("No Nextcloud answers at this address.");
  return data.versionstring ?? "";
}

// Redirects are not followed, so the admin password never reaches another host
async function send(c: Connection, admin: Admin, method: string, path: string, body?: unknown, extra: Record<string, string> = {}, timeout = 30_000) {
  const res = await fetch(c.nextcloud_url + path, { method, redirect: "manual", signal: AbortSignal.timeout(timeout),
    headers: { Authorization: `Basic ${Buffer.from(`${admin.user}:${admin.password}`).toString("base64")}`,
      "OCS-APIRequest": "true", Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...extra },
    body: body ? JSON.stringify(body) : undefined });
  return { res, data: (await res.json().catch(() => null)) as any };
}

/** Older versions, 27 for example, want a token from a session here, just like their own pages. */
async function csrfSession(c: Connection, admin: Admin): Promise<Record<string, string> | null> {
  const { res, data } = await send(c, admin, "GET", "/index.php/csrftoken");
  const cookies = new Map(res.headers.getSetCookie().map((line) => { const pair = line.split(";")[0]!, i = pair.indexOf("="); return [pair.slice(0, i), pair.slice(i + 1)] as const; }));
  return res.status === 200 && data?.token ? { requesttoken: String(data.token), Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : null;
}

export async function request(c: Connection, admin: Admin, method: string, path: string, body?: unknown, timeout?: number) {
  const first = await send(c, admin, method, path, body, {}, timeout);
  // Rejected before anything happened, so repeating it is safe
  const session = first.res.status === 412 ? await csrfSession(c, admin) : null;
  return session ? send(c, admin, method, path, body, session, timeout) : first;
}

async function call(c: Connection, admin: Admin, method: string, path: string, body?: unknown) {
  const { res, data } = await request(c, admin, method, path, body);
  if (res.status === 401) throw new AppError("Nextcloud rejects the login. With two-factor authentication, please mount by hand.");
  if (res.status === 403) throw new AppError("Nextcloud requires the real password of an administrator, an app password is not enough.");
  return { status: res.status, data };
}

/** Bytes the user already has in Nextcloud. They stay there and are hidden once "/" is mounted. */
export async function usedBytes(c: Connection, admin: Admin) {
  const { status, data } = await call(c, admin, "GET", `/ocs/v2.php/cloud/users/${encodeURIComponent(c.nextcloud_user)}?format=json`);
  if (status !== 200) throw new AppError("The user “{user}” does not exist in this Nextcloud.", { user: c.nextcloud_user });
  return Number(data?.ocs?.data?.quota?.used ?? 0);
}

const STORAGES = "/index.php/apps/files_external/globalstorages";

const storage = (c: Connection, folder: string, name: string) => {
  const b = bridgeAddress(c, folder);
  return { mountPoint: name, backend: "dav", authMechanism: "password::password",
    backendOptions: { host: b.host, root: b.root, secure: b.secure, user: b.user, password: b.password },
    mountOptions: { enable_sharing: true, previews: true, filesystem_check_changes: 1 },
    applicableUsers: [c.nextcloud_user], applicableGroups: [], priority: 100 };
};

/**
 * Only switches the app on if it does not answer. The settings page comes first: up to some version after 27 the public API
 * marks the app as enabled without creating its tables, and the settings page also repairs that.
 */
async function enableStorages(c: Connection, admin: Admin) {
  const works = async () => (await call(c, admin, "GET", STORAGES)).status === 200;
  if (await works()) return;
  await call(c, admin, "POST", "/index.php/settings/apps/enable", { appIds: ["files_external"], groups: [] });
  if (await works()) return;
  await call(c, admin, "POST", "/ocs/v2.php/cloud/apps/files_external?format=json");
  if (!await works()) throw new AppError("The app “External storage support” could not be enabled. Please enable it in Nextcloud under Apps and try again.");
}

export async function mount(c: Connection, admin: Admin, folder: string, name = folder): Promise<number> {
  await enableStorages(c, admin);
  const { status, data } = await call(c, admin, "POST", STORAGES, storage(c, folder, name));
  if (status !== 201 || !data?.id) throw new AppError("Nextcloud refused the mount: {reason}", { reason: String(data?.message || status) });
  if (data.status !== 0) {
    await call(c, admin, "DELETE", `${STORAGES}/${data.id}`);
    throw new AppError("Nextcloud cannot reach the bridge at {url}. The mount has been removed again.", { url: bridgeAddress(c, folder).url });
  }
  return data.id as number;
}

export async function unmount(c: Connection, admin: Admin, mountId: number) {
  const { status } = await call(c, admin, "DELETE", `${STORAGES}/${mountId}`);
  if (status !== 204 && status !== 404) throw new AppError("Nextcloud did not remove the mount (status {status}).", { status });
}
