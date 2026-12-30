import { decrypt, encrypt } from "./crypto.ts";
import { googleClient, updateConnection, type Connection } from "./connections.ts";
import { AppError } from "./i18n.ts";

// Only files created through this Google project are visible, never the rest of the Drive
const SCOPE = "https://www.googleapis.com/auth/drive.file";
export const redirectUri = () => new URL("/api/google/callback", process.env.APP_URL || "http://localhost:3100").toString();

export function consentUrl(c: Connection, state: string) {
  const client = googleClient(c);
  if (!client) throw new AppError("No Google client has been entered for this connection yet.");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  for (const [k, v] of Object.entries({ client_id: client.id, redirect_uri: redirectUri(), response_type: "code",
    access_type: "offline", prompt: "consent select_account", scope: SCOPE, state })) url.searchParams.set(k, v);
  return url.toString();
}

async function token(params: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams(params), signal: AbortSignal.timeout(15_000) });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) {
    throw data.error === "invalid_grant" ? new AppError("The Google consent has expired or was revoked. Please connect again.")
      : new AppError("Google rejected the login: {reason}", { reason: data.error_description || data.error || String(res.status) });
  }
  return data;
}

async function drive<T>(access: string, path: string, init: RequestInit = {}) {
  const res = await fetch(`https://www.googleapis.com/drive/v3/${path}`, { ...init, signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" } });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(`Google Drive: ${data.error?.message || res.status}`);
  return data;
}

export async function finishConsent(c: Connection, code: string) {
  const client = googleClient(c);
  if (!client) throw new AppError("The Google client is missing.");
  const t = await token({ code, client_id: client.id, client_secret: client.secret, redirect_uri: redirectUri(), grant_type: "authorization_code" });
  if (!t.refresh_token) throw new AppError("Google did not grant lasting access. Please connect again.");
  await attachDrive(c, t.refresh_token, t.access_token!);
}

export async function attachDrive(c: Connection, refresh: string, access: string) {
  const { user } = await drive<{ user: { emailAddress: string } }>(access, "about?fields=user");
  let folder = c.folder_id;
  if (folder && c.google_account && c.google_account !== user.emailAddress) {
    throw new AppError("This connection belongs to {account}. The files are there, please sign in with that account.", { account: c.google_account });
  }
  if (!folder) {
    folder = (await drive<{ id: string }>(access, "files?fields=id", { method: "POST",
      body: JSON.stringify({ name: `Nextcloud ${c.name}`, mimeType: "application/vnd.google-apps.folder" }) })).id;
  }
  updateConnection(c.id, { refresh_token: encrypt(refresh), google_account: user.emailAddress, folder_id: folder });
}

type Quota = { used: number; limit: number | null };
const cache = new Map<string, { until: number; value: Promise<Quota> }>();

/** Storage of the whole Google account, cached because the page refreshes every few seconds. */
export function driveQuota(c: Connection): Promise<Quota> {
  const key = `${c.id}:${c.revision}`, hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = (async () => {
    const client = googleClient(c);
    if (!client || !c.refresh_token) throw new AppError("Google Drive is not connected.");
    const t = await token({ client_id: client.id, client_secret: client.secret, refresh_token: decrypt(c.refresh_token), grant_type: "refresh_token" });
    const { storageQuota: q } = await drive<{ storageQuota: { usage: string; limit?: string } }>(t.access_token!, "about?fields=storageQuota");
    return { used: Number(q.usage), limit: q.limit ? Number(q.limit) : null };
  })();
  cache.set(key, { until: Date.now() + 120_000, value });
  return value;
}
