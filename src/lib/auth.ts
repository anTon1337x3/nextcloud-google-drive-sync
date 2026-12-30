import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCustomer, type Customer } from "./customers.ts";
import { adminVersion, readSession, SESSION, writeSession } from "./session.ts";

const DAYS = 14;
export type User = { role: "admin" } | { role: "customer"; customer: Customer };
export const secureCookies = () => (process.env.APP_URL ?? "").startsWith("https:");

export const MIN_ADMIN_PASSWORD = 12;
/** A short password is fine while the app only runs on this computer. */
export function adminPasswordTooShort() {
  const local = ["localhost", "127.0.0.1"].includes(new URL(process.env.APP_URL || "http://localhost:3100").hostname);
  return !local && (process.env.APP_PASSWORD ?? "").length < MIN_ADMIN_PASSWORD;
}

export async function openSession(customer?: Customer) {
  const value = writeSession(customer ? { role: "customer", id: customer.id, version: String(customer.session_version) }
    : { role: "admin", id: "admin", version: adminVersion() }, Date.now() + DAYS * 86_400_000);
  (await cookies()).set(SESSION, value, { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/", maxAge: DAYS * 86_400 });
}

export async function currentUser(): Promise<User | null> {
  const s = readSession((await cookies()).get(SESSION)?.value);
  if (!s) return null;
  if (s.role === "admin") return s.version === adminVersion() ? { role: "admin" } : null;
  const customer = getCustomer(s.id);
  return customer && !customer.blocked && String(customer.session_version) === s.version ? { role: "customer", customer } : null;
}

/** Checked in every page, action and route: the proxy alone is not a security boundary. */
export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}
export async function requireAdmin() {
  if ((await requireUser()).role !== "admin") redirect("/portal");
}
export async function requireCustomer() {
  const user = await requireUser();
  if (user.role !== "customer") redirect("/");
  return user.customer;
}
