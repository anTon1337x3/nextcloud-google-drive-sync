import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { requireUser, secureCookies } from "@/lib/auth";
import { getConnection } from "@/lib/connections";
import { sign } from "@/lib/crypto";
import { consentUrl } from "@/lib/google";

export async function GET(req: NextRequest) {
  const user = await requireUser(), home = user.role === "admin" ? "/" : "/portal";
  const base = process.env.APP_URL || "http://localhost:3100";
  const c = getConnection(req.nextUrl.searchParams.get("id") ?? "");
  if (!c || (user.role === "customer" && c.customer_id !== user.customer.id)) return NextResponse.redirect(new URL(home, base));
  const nonce = randomBytes(16).toString("hex");
  try {
    const res = NextResponse.redirect(consentUrl(c, `${c.id}.${sign(`oauth:${c.id}:${nonce}`)}`));
    res.cookies.set("google_nonce", nonce, { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/api/google", maxAge: 600 });
    return res;
  } catch { return NextResponse.redirect(new URL(user.role === "admin" ? `/connections/${c.id}?tab=google` : "/portal", base)); }
}
