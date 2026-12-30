import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { db } from "./db.ts";
import { AppError, say } from "./i18n.ts";

export type Customer = { id: string; name: string; email: string; password_hash: string | null; blocked: number;
  session_version: number; created_at: number; last_login: number | null };
export const INVITE_DAYS = 7;
export const MIN_PASSWORD = 10;

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number, options: object) => Promise<Buffer>;
const COST = { N: 32768, r: 8, p: 3, maxmem: 96 * 1024 * 1024 };
async function hash(password: string, salt = randomBytes(16)) {
  return `${salt.toString("base64")}:${(await derive(password, salt, 32, COST)).toString("base64")}`;
}
const DUMMY = `${Buffer.alloc(16).toString("base64")}:${Buffer.alloc(32).toString("base64")}`;

export const listCustomers = () => db().prepare("SELECT * FROM customers ORDER BY name COLLATE NOCASE").all() as unknown as Customer[];
export const getCustomer = (id: string) => db().prepare("SELECT * FROM customers WHERE id = ?").get(id) as unknown as Customer | undefined;
export const customerState = (c: Customer) => c.blocked ? { tone: "bad", label: say("Blocked") } as const
  : c.password_hash ? { tone: "ok", label: say("Active") } as const : { tone: "busy", label: say("Invited") } as const;

function clean(name: string, email: string) {
  const mail = email.trim().toLowerCase();
  if (!name.trim()) throw new AppError("The name is missing.");
  if (mail.length > 254 || !/^[^\s@<>",;:]+@[^\s@<>",;:]+\.[^\s@<>",;:]+$/.test(mail)) throw new AppError("The email address is not valid.");
  return [name.trim().replace(/\s+/g, " ").slice(0, 120), mail] as const;
}
function taken(e: unknown): never {
  throw e instanceof Error && /UNIQUE/.test(e.message) ? new AppError("A customer with this email address already exists.") : e;
}

export function createCustomer(name: string, email: string) {
  const id = randomBytes(8).toString("hex");
  try { db().prepare("INSERT INTO customers (id, name, email, created_at) VALUES (?, ?, ?, ?)").run(id, ...clean(name, email), Date.now()); } catch (e) { taken(e); }
  return getCustomer(id)!;
}
/** A new address ends open sessions and invitations that went to the old one. */
export function renameCustomer(c: Customer, name: string, email: string) {
  const [n, mail] = clean(name, email);
  try { db().prepare("UPDATE customers SET name = ?, email = ? WHERE id = ?").run(n, mail, c.id); } catch (e) { taken(e); }
  if (mail !== c.email) revoke(c.id);
}
function revoke(id: string) {
  db().prepare("DELETE FROM invites WHERE customer_id = ?").run(id);
  db().prepare("UPDATE customers SET session_version = session_version + 1 WHERE id = ?").run(id);
}
export function setBlocked(id: string, blocked: boolean) {
  db().prepare("UPDATE customers SET blocked = ? WHERE id = ?").run(blocked ? 1 : 0, id);
  revoke(id);
}
export const deleteCustomer = (id: string) => db().prepare("DELETE FROM customers WHERE id = ?").run(id);

export function assignConnections(id: string, connections: string[]) {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    d.prepare("UPDATE connections SET customer_id = NULL WHERE customer_id = ?").run(id);
    // Never takes a connection away from another customer
    for (const c of connections) d.prepare("UPDATE connections SET customer_id = ? WHERE id = ? AND customer_id IS NULL").run(id, c);
    d.exec("COMMIT");
  } catch (e) { d.exec("ROLLBACK"); throw e; }
}

export async function checkLogin(email: string, password: string) {
  const c = db().prepare("SELECT * FROM customers WHERE email = ?").get(email.trim().toLowerCase()) as unknown as Customer | undefined;
  // Unknown addresses cost the same time as known ones
  const [salt, expected] = (c?.password_hash ?? DUMMY).split(":").map((x) => Buffer.from(x, "base64")) as [Buffer, Buffer];
  const ok = timingSafeEqual(await derive(password, salt, 32, COST), expected);
  if (!ok || !c?.password_hash || c.blocked) return null;
  db().prepare("UPDATE customers SET last_login = ? WHERE id = ?").run(Date.now(), c.id);
  return c;
}

// Only the hash is stored, so a database copy contains no usable link
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export function createInvite(id: string) {
  const token = randomBytes(32).toString("base64url");
  db().prepare("DELETE FROM invites WHERE customer_id = ? OR expires_at < ?").run(id, Date.now());
  db().prepare("INSERT INTO invites VALUES (?, ?, ?)").run(digest(token), id, Date.now() + INVITE_DAYS * 86_400_000);
  return new URL(`/invite/${token}`, process.env.APP_URL || "http://localhost:3100").toString();
}
export function findInvite(token: string) {
  return db().prepare("SELECT c.* FROM invites i JOIN customers c ON c.id = i.customer_id WHERE i.token_hash = ? AND i.expires_at > ? AND c.blocked = 0")
    .get(digest(token), Date.now()) as unknown as Customer | undefined;
}
export async function acceptInvite(token: string, password: string) {
  const c = findInvite(token);
  if (!c) return null;
  const value = await hash(password);
  // Deleting is what claims the link, so two requests cannot both use it
  if (!db().prepare("DELETE FROM invites WHERE token_hash = ?").run(digest(token)).changes) return null;
  db().prepare("UPDATE customers SET password_hash = ?, session_version = session_version + 1, last_login = ? WHERE id = ?").run(value, Date.now(), c.id);
  return getCustomer(c.id)!;
}
