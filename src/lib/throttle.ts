import { isIPv6 } from "node:net";

const WINDOW_MS = 60_000, LIMIT = 5;
/** Failed logins of the last minute. */
const failures = new Map<string, number[]>();

export function throttled(key: string) {
  const now = Date.now();
  for (const [k, v] of failures) { const left = v.filter((t) => t > now - WINDOW_MS); if (left.length) failures.set(k, left); else failures.delete(k); }
  return (failures.get(key)?.length ?? 0) >= LIMIT;
}
export const missed = (key: string) => failures.set(key, [...(failures.get(key) ?? []), Date.now()]);
export const forgive = (key: string) => failures.delete(key);

/** Only the last entry comes from our own reverse proxy, anything before it may be made up by the client. */
export function clientAddress(forwardedFor: string | null) {
  const ip = (forwardedFor ?? "").split(",").at(-1)!.trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
  if (!isIPv6(ip)) return ip || "unknown";
  // One IPv6 connection usually owns a whole /64, so single addresses would be no limit at all
  const [head, tail] = ip.split("::") as [string, string | undefined];
  const left = head.split(":").filter(Boolean), right = (tail ?? "").split(":").filter(Boolean);
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}
