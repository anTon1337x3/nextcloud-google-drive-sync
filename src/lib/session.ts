import { same, sign } from "./crypto.ts";

export const SESSION = "bridge_session";
export type Session = { role: "admin" | "customer"; id: string; version: string };

/** Changing APP_PASSWORD signs every administrator out. */
export const adminVersion = () => sign(`admin:${process.env.APP_PASSWORD ?? ""}`).slice(0, 12);

export function writeSession(s: Session, until: number) {
  const body = [s.role, s.id, s.version, until].join(".");
  return `${body}.${sign(`session:${body}`)}`;
}

/** Signature and expiry only. Whether the account still exists is checked in auth.ts. */
export function readSession(value: string | undefined): Session | null {
  const parts = (value ?? "").split(".");
  if (parts.length !== 5) return null;
  const [role, id, version, until, mac] = parts as [string, string, string, string, string];
  if (!same(mac, sign(`session:${role}.${id}.${version}.${until}`)) || !(Number(until) > Date.now())) return null;
  return role === "admin" || role === "customer" ? { role, id, version } : null;
}
