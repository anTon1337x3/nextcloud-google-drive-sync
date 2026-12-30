import { NextResponse, type NextRequest } from "next/server";
import { requireUser, secureCookies } from "@/lib/auth";
import { getConnection } from "@/lib/connections";
import { same, sign } from "@/lib/crypto";
import { finishConsent } from "@/lib/google";
import { pack, say, sayOf, type Say } from "@/lib/i18n";

export async function GET(req: NextRequest) {
  const user = await requireUser(), home = user.role === "admin" ? "/" : "/portal";
  const q = req.nextUrl.searchParams, base = process.env.APP_URL || "http://localhost:3100";
  const [id, mac] = (q.get("state") ?? "").split("."), nonce = req.cookies.get("google_nonce")?.value;
  const c = getConnection(id ?? "");
  if (!c || (user.role === "customer" && c.customer_id !== user.customer.id) || !mac || !nonce || !same(mac, sign(`oauth:${id}:${nonce}`))) return NextResponse.redirect(new URL(home, base));
  let error: Say = "";
  if (q.get("error")) error = q.get("error") === "access_denied" ? say("The consent at Google was cancelled.") : say("Google refused the consent.");
  else try { await finishConsent(c, q.get("code") ?? ""); } catch (e) { error = sayOf(e); }
  const res = NextResponse.redirect(new URL(user.role === "admin" ? `/connections/${c.id}` : "/portal", base));
  res.cookies.delete({ name: "google_nonce", path: "/api/google" });
  if (error) res.cookies.set("google_error", encodeURIComponent(pack(error)), { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/", maxAge: 15 });
  return res;
}
