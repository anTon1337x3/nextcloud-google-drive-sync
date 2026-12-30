"use server";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { cookies, headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { adminPasswordTooShort, MIN_ADMIN_PASSWORD, openSession, requireAdmin, requireCustomer, secureCookies } from "@/lib/auth";
import { bridgeAlive, createConnection, deleteConnection, getConnection, getStatus, googleClient, mountedFolders, pendingFolders, setMount, updateConnection, type Connection } from "@/lib/connections";
import { checkConfig } from "@/lib/config-lines";
import { encrypt, same } from "@/lib/crypto";
import { acceptInvite, assignConnections, checkLogin, createCustomer, createInvite, deleteCustomer, getCustomer, MIN_PASSWORD, renameCustomer, setBlocked, type Customer } from "@/lib/customers";
import { dataDir, getSetting, setSetting } from "@/lib/db";
import { adoptDraft, browse, browseDraft, changeFolders, checkNewFolders, cleanFolder, coveredFolders, endLookup, type Folders } from "@/lib/folders";
import { AppError, isLang, say, sayOf, unreachable, type Say } from "@/lib/i18n";
import { LANG } from "@/lib/lang";
import { mailReady, sendInvite, sendTest } from "@/lib/mail";
import { SESSION } from "@/lib/session";
import { clientAddress, forgive, missed, throttled } from "@/lib/throttle";
import { blocksMount, cancelTransfer, enableTransfer, forgetCopies, getTransfer, manifestPath, patchTransfer, repeatShares, switchOver, unmountedAgain } from "@/lib/transfers";
import { checkNextcloud, mount, normalizeUrl, unmount, usedBytes } from "@/lib/nextcloud";

export type Result = { error?: Say; done?: Say; confirm?: Say; link?: string } | null;
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function fail(e: unknown): Result {
  unstable_rethrow(e); // Redirects travel as exceptions
  return { error: sayOf(e) };
}

const WAIT = { error: say("Too many attempts. Please wait a minute.") };
const address = async () => clientAddress((await headers()).get("x-forwarded-for"));

export async function login(_: Result, f: FormData): Promise<Result> {
  const expected = process.env.APP_PASSWORD;
  if (!expected) return { error: say("APP_PASSWORD is not set.") };
  if (adminPasswordTooShort()) return { error: say("APP_PASSWORD is too short. Please set at least {min} characters on the server and restart the app.", { min: MIN_ADMIN_PASSWORD }) };
  // Per address, so nobody can lock the administrator out from elsewhere
  const key = `admin:${await address()}`;
  if (throttled(key)) return WAIT;
  if (!same(String(f.get("password") ?? ""), expected)) { missed(key); return { error: say("The password is wrong.") }; }
  forgive(key);
  await openSession();
  redirect("/");
}

export async function customerLogin(_: Result, f: FormData): Promise<Result> {
  // Per address and account: customers behind the same connection do not block each other either
  const key = `customer:${await address()}:${text(f, "email").toLowerCase().slice(0, 254)}`;
  if (throttled(key)) return WAIT;
  // Counted before the check, so parallel attempts cannot slip through
  missed(key);
  const c = await checkLogin(text(f, "email"), String(f.get("password") ?? "").slice(0, 200));
  if (!c) return { error: say("Email address or password is wrong.") };
  forgive(key);
  await openSession(c);
  redirect("/portal");
}

export async function accept(_: Result, f: FormData): Promise<Result> {
  const password = String(f.get("password") ?? "");
  if (password.length < MIN_PASSWORD) return { error: say("The password needs at least {min} characters.", { min: MIN_PASSWORD }) };
  if (password.length > 200) return { error: say("The password is too long.") };
  if (password !== String(f.get("repeat") ?? "")) return { error: say("The two passwords do not match.") };
  const c = await acceptInvite(text(f, "token"), password);
  if (!c) return { error: say("This link is no longer valid. Please ask for a new one.") };
  await openSession(c);
  redirect("/portal");
}
/** Kept in the browser, so everyone chooses for themselves, also before signing in. */
export async function setLanguage(lang: string) {
  if (!isLang(lang)) return;
  (await cookies()).set(LANG, lang, { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/", maxAge: 365 * 86_400 });
  revalidatePath("/", "layout");
}
export async function logout() { (await cookies()).delete(SESSION); redirect("/login"); }

async function load(f: FormData): Promise<Connection> {
  await requireAdmin();
  const c = getConnection(text(f, "id"));
  if (!c) throw new AppError("This connection no longer exists.");
  return c;
}

const chosenFolders = (f: FormData) => f.get("scope") === "all" ? ["/"] : f.getAll("folder").map((p) => cleanFolder(String(p)));

export async function create(_: Result, f: FormData): Promise<Result> {
  await requireAdmin();
  let id: string;
  try {
    const name = text(f, "name"), user = text(f, "user");
    if (!name || !user) return { error: say("Name and Nextcloud user are missing.") };
    const url = normalizeUrl(text(f, "url"));
    await checkNextcloud(url);
    const draft = text(f, "draft"), folders = await checkNewFolders({ nextcloud_url: url, nextcloud_user: user }, draft, chosenFolders(f));
    const local = f.get("storage") === "local" && process.env.ALLOW_LOCAL_STORAGE === "1";
    id = createConnection({ name, nextcloud_url: url, nextcloud_user: user, folders, storage: local ? "local" : "gdrive" });
    if (f.get("transfer") === "yes") enableTransfer(id);
    await adoptDraft(getConnection(id)!, draft);
  } catch (e) { return fail(e); }
  redirect(`/connections/${id}`);
}

export async function saveConnection(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f), name = text(f, "name"), cache = Number(text(f, "cache"));
    if (!name) return { error: say("The name is missing.") };
    if (!Number.isInteger(cache) || cache < 1 || cache > 500) return { error: say("The cache must be between 1 and 500 GB.") };
    updateConnection(c.id, { name, ...(cache !== c.cache_gb ? { cache_gb: cache } : {}) });
    revalidatePath("/", "layout");
    return { done: say("Saved.") };
  } catch (e) { return fail(e); }
}

export async function saveFolder(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f), result = await changeFolders(c, chosenFolders(f),
      { user: text(f, "admin"), password: String(f.get("password") ?? "") }, f.get("confirmed") === "yes");
    revalidatePath("/", "layout");
    return result;
  } catch (e) { return fail(e); }
}
const unanswered = (e: unknown) => ({ error: unreachable(e) ? say("Nextcloud is not responding right now.") : sayOf(e) });
/** Folders of the user's Nextcloud, or that a login is needed first. */
export async function browseAction(id: string, path: string): Promise<Folders | { error: Say }> {
  await requireAdmin();
  try {
    const c = getConnection(String(id));
    return c ? await browse(c, String(path)) : { error: say("This connection no longer exists.") };
  } catch (e) { return unanswered(e); }
}
/** The same before the connection exists. */
export async function browseDraftAction(draft: string, url: string, path: string): Promise<(Folders & { draft: string }) | { error: Say }> {
  await requireAdmin();
  try { return await browseDraft(String(draft), String(url).trim(), String(path)); } catch (e) { return unanswered(e); }
}

function clientInput(f: FormData) {
  const clientId = text(f, "client_id"), secret = text(f, "client_secret");
  if (!/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId)) throw new AppError("The client ID looks like this: 1234-abc.apps.googleusercontent.com");
  if (!secret) throw new AppError("The client secret is missing.");
  if (secret.length > 200 || /\s/.test(secret)) throw new AppError("The client secret is not valid.");
  return { clientId, secret: encrypt(secret) };
}
/** Google shows files only to the project that created them, so a connection with files must stay in its project. */
function keepsProject(c: Connection, clientId: string) {
  const current = googleClient(c);
  if (c.folder_id && current && current.id.split("-")[0] !== clientId.split("-")[0]) {
    throw new AppError("There are already files at Google for “{name}”. With a client from another Google project they could no longer be reached. Please use a client from the same project.", { name: c.name });
  }
}
function setOwnClient(c: Connection, f: FormData): Result {
  const { clientId, secret } = clientInput(f);
  keepsProject(c, clientId);
  // A refresh token only works with the client that requested it
  updateConnection(c.id, { client_id: clientId, client_secret: secret, ...(googleClient(c)?.id === clientId ? {} : { refresh_token: null }) });
  revalidatePath("/", "layout");
  return { done: say("Saved. Now connect Google.") };
}

export async function saveClient(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f);
    return c.storage === "gdrive" ? setOwnClient(c, f) : { error: say("This connection does not use Google Drive.") };
  } catch (e) { return fail(e); }
}
export async function saveOwnClient(_: Result, f: FormData): Promise<Result> {
  const customer = await requireCustomer();
  try {
    const c = getConnection(text(f, "id"));
    if (!c || c.customer_id !== customer.id || c.storage !== "gdrive") return { error: say("This connection does not exist.") };
    return setOwnClient(c, f);
  } catch (e) { return fail(e); }
}

export async function toggle(_: Result, f: FormData): Promise<Result> {
  try { const c = await load(f); updateConnection(c.id, { enabled: c.enabled ? 0 : 1 }); revalidatePath("/", "layout"); return null; }
  catch (e) { return fail(e); }
}

export async function mountAction(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f), admin = { user: text(f, "admin"), password: String(f.get("password") ?? "") };
    const open = pendingFolders(c);
    if (!open.length) return { error: say("All folders are already mounted.") };
    if (blocksMount(getTransfer(c.id))) return { error: say("Transfer the existing files first or turn the transfer off.") };
    if (!bridgeAlive() || getStatus(c.id)?.state !== "running") return { error: say("The bridge is not running yet. Please connect the storage first.") };
    if (c.root_folder || open.some((x) => !x.ready)) return { error: say("The bridge is creating the folders. Please try again in a few seconds.") };
    const used = await usedBytes(c, admin);
    if (open[0]!.path === "/" && used > 0 && f.get("confirmed") !== "yes") {
      return { confirm: say("{user} already has {size} in Nextcloud. These files are not deleted, but they are no longer visible after mounting until you move them.", { user: c.nextcloud_user, size: { bytes: used } }) };
    }
    const covered = open[0]!.path === "/" ? [] : await coveredFolders(c);
    if (covered.length && f.get("confirmed") !== "yes") return { confirm: say("There are already files in {folders}. They are not deleted, but hidden after mounting. If they should go to Google, turn on the transfer first.", { folders: { list: covered, quoted: true } }) };
    for (const x of open) { setMount(c.id, x.path, await mount(c, admin, x.path)); await forgetCopies(c.id); }
    revalidatePath("/", "layout");
    return { done: say("Mounted.") };
  } catch (e) { revalidatePath("/", "layout"); return fail(e); }
}

export async function unmountAction(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f);
    if (!mountedFolders(c).length) return { error: say("Nothing is mounted here.") };
    for (const x of mountedFolders(c)) { await unmount(c, { user: text(f, "admin"), password: String(f.get("password") ?? "") }, x.mount_id!); setMount(c.id, x.path, null); }
    revalidatePath("/", "layout");
    return { done: say("The mount has been removed.") };
  } catch (e) { return fail(e); }
}

export async function checkConfigAction(_: Result, f: FormData): Promise<Result> {
  try {
    await checkConfig(await load(f), { user: text(f, "admin"), password: String(f.get("password") ?? "") });
    revalidatePath("/", "layout");
    return { done: say("Checked.") };
  } catch (e) { return fail(e); }
}

export async function remove(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f), s = getStatus(c.id);
    if (mountedFolders(c).length) return { error: say("Please remove the mount in Nextcloud first.") };
    if (s && (s.pending > 0 || (s.state !== "running" && s.cache_bytes > 0))) {
      return { error: say("The bridge may still hold files that have not reached Google. Deleting is only possible once it runs and nothing is waiting.") };
    }
    const t = getTransfer(c.id);
    if (t?.state === "switching" || t?.state === "purging") return { error: say("The transfer of the existing files is still running.") };
    if (t && t.state !== "switched") await cancelTransfer(c, t);
    await endLookup(c);
    deleteConnection(c.id);
    // The bridge process needs a moment to end rclone before its cache can go
    await new Promise((r) => setTimeout(r, 4_000));
    await rm(join(dataDir(), "cache", c.id), { recursive: true, force: true });
    await rm(manifestPath(c.id), { force: true });
  } catch (e) { return fail(e); }
  revalidatePath("/", "layout");
  redirect("/");
}

/** Falls back to a link to pass on by hand, so a broken mail server never blocks an invitation. */
async function invite(c: Customer, byMail: boolean): Promise<Result> {
  const link = createInvite(c.id);
  if (!byMail) return { done: say("This link is valid for 7 days and only once. Older links no longer work."), link };
  if (!mailReady()) return { done: say("Email is not set up yet. Pass this link on yourself:"), link };
  try { await sendInvite(c, link); return { done: say("Invitation sent to {email}.", { email: c.email }) }; }
  catch (e) { return { error: [sayOf(e), say("Pass this link on yourself:")], link }; }
}
async function loadCustomer(f: FormData) {
  await requireAdmin();
  const c = getCustomer(text(f, "customer"));
  if (!c) throw new AppError("This customer no longer exists.");
  return c;
}

export async function addCustomer(_: Result, f: FormData): Promise<Result> {
  await requireAdmin();
  try {
    const c = createCustomer(text(f, "name"), text(f, "email"));
    assignConnections(c.id, f.getAll("connections").map(String));
    const result = await invite(c, true);
    revalidatePath("/", "layout");
    return result;
  } catch (e) { return fail(e); }
}
export async function saveCustomer(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await loadCustomer(f);
    renameCustomer(c, text(f, "name"), text(f, "email"));
    assignConnections(c.id, f.getAll("connections").map(String));
    revalidatePath("/", "layout");
    return { done: say("Saved.") };
  } catch (e) { return fail(e); }
}
async function reinvite(f: FormData, byMail: boolean): Promise<Result> {
  try {
    const c = await loadCustomer(f);
    if (c.blocked) return { error: say("Access is blocked. Please unblock it first.") };
    return await invite(c, byMail);
  } catch (e) { return fail(e); }
}
export async function mailInvite(_: Result, f: FormData) { return reinvite(f, true); }
export async function linkInvite(_: Result, f: FormData) { return reinvite(f, false); }
export async function toggleCustomer(_: Result, f: FormData): Promise<Result> {
  try { const c = await loadCustomer(f); setBlocked(c.id, !c.blocked); revalidatePath("/", "layout"); return null; } catch (e) { return fail(e); }
}
export async function removeCustomer(_: Result, f: FormData): Promise<Result> {
  try { deleteCustomer((await loadCustomer(f)).id); } catch (e) { return fail(e); }
  revalidatePath("/", "layout");
  redirect("/customers");
}

export async function saveMail(_: Result, f: FormData): Promise<Result> {
  await requireAdmin();
  try {
    const host = text(f, "host"), port = Number(text(f, "port")), from = text(f, "from"), user = text(f, "user"), password = String(f.get("password") ?? "");
    if (!/^[a-z0-9.-]+$/i.test(host)) return { error: say("The mail server is not valid.") };
    if (!Number.isInteger(port) || port < 1 || port > 65535) return { error: say("The port is not valid.") };
    if (!/^[^\r\n]*@[^\r\n]+$/.test(from)) return { error: say("The sender is not valid.") };
    // A stored password only ever goes to the server it was entered for
    const moved = host !== getSetting("smtp_host") || user !== getSetting("smtp_user");
    if (user && !password && (moved || !getSetting("smtp_password"))) return { error: say("Please enter the password for this server.") };
    if (password || moved) setSetting("smtp_password", password ? encrypt(password) : "");
    for (const [k, v] of Object.entries({ host, port: String(port), from, user })) setSetting(`smtp_${k}`, v);
    revalidatePath("/", "layout");
    return { done: say("Saved.") };
  } catch (e) { return fail(e); }
}
export async function testMail(_: Result, f: FormData): Promise<Result> {
  await requireAdmin();
  try { await sendTest(text(f, "to")); return { done: say("Test message sent.") }; } catch (e) { return fail(e); }
}

async function loadTransfer(f: FormData) {
  const c = await load(f), t = getTransfer(c.id);
  if (!t) throw new AppError("No transfer is turned on for this connection.");
  return { c, t };
}
export async function enableTransferAction(_: Result, f: FormData): Promise<Result> {
  try {
    const c = await load(f);
    if (!pendingFolders(c).length) return { error: say("All folders are already mounted. Please remove the mount first.") };
    enableTransfer(c.id);
    revalidatePath("/", "layout");
    return null;
  } catch (e) { return fail(e); }
}
export async function cancelTransferAction(_: Result, f: FormData): Promise<Result> {
  try { const { c, t } = await loadTransfer(f); await cancelTransfer(c, t); revalidatePath("/", "layout"); return null; } catch (e) { return fail(e); }
}
export async function retryTransferAction(_: Result, f: FormData): Promise<Result> {
  try { const { c } = await loadTransfer(f); patchTransfer(c.id, { state: "running", message: "" }, "error"); revalidatePath("/", "layout"); return null; } catch (e) { return fail(e); }
}
export async function switchAction(_: Result, f: FormData): Promise<Result> {
  try {
    const { c, t } = await loadTransfer(f);
    if (!pendingFolders(c).length && t.state !== "switching") return { error: say("All folders are already mounted.") };
    if (!bridgeAlive() || getStatus(c.id)?.state !== "running") return { error: say("The bridge is not running right now. Please try again in a moment.") };
    if (f.get("confirmed") !== "yes") return { confirm: [say("The originals of {user} now move to the trash of the Nextcloud.", { user: c.nextcloud_user }), t.shares ? say("Shares are created again afterwards.") : ""] };
    const again = await switchOver(c, t, { user: text(f, "admin"), password: String(f.get("password") ?? "") });
    revalidatePath("/", "layout");
    return again ? { error: again } : { done: say("Switched over.") };
  } catch (e) { revalidatePath("/", "layout"); return fail(e); }
}
export async function repeatSharesAction(_: Result, f: FormData): Promise<Result> {
  try {
    const { c, t } = await loadTransfer(f), left = await repeatShares(c, t, { user: text(f, "admin"), password: String(f.get("password") ?? "") });
    revalidatePath("/", "layout");
    return left ? { error: say("{count} shares still could not be created.", { count: left }) } : { done: say("All shares have been created.") };
  } catch (e) { return fail(e); }
}
export async function purgeAction(_: Result, f: FormData): Promise<Result> {
  try {
    const { c, t } = await loadTransfer(f);
    const lost = unmountedAgain(c, t);
    if (lost.length) return { error: say("No longer mounted: {folders}. Therefore nothing is deleted.", { folders: { list: lost } }) };
    if (f.get("confirmed") !== "yes") return { confirm: say("{count} originals ({size}) are deleted from the trash of the Nextcloud. After that they only exist at Google. This cannot be undone.", { count: t.files, size: { bytes: t.bytes } }) };
    if (!patchTransfer(c.id, { state: "purging", message: "" }, "switched")) return { error: say("There is nothing to delete here right now.") };
    revalidatePath("/", "layout");
    return null;
  } catch (e) { return fail(e); }
}
