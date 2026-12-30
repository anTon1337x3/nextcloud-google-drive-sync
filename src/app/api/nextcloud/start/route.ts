import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { getConnection } from "@/lib/connections";
import { startDraftLogin, startLookup } from "@/lib/folders";
import { getTransfer, startLogin } from "@/lib/transfers";

/** Opens Nextcloud's own login page. The bridge process collects the app password afterwards. */
export async function GET(req: NextRequest) {
  const user = await requireUser(), base = process.env.APP_URL || "http://localhost:3100";
  const draft = req.nextUrl.searchParams.get("draft");
  if (draft && user.role === "admin") {
    try { return NextResponse.redirect(await startDraftLogin(draft)); }
    catch (e) { console.error("nextcloud login:", e instanceof Error ? e.message : e); return NextResponse.redirect(new URL("/connections/new?login=failed", base)); }
  }
  const c = getConnection(req.nextUrl.searchParams.get("id") ?? "");
  if (!c || (user.role === "customer" && c.customer_id !== user.customer.id)) return NextResponse.redirect(new URL("/", base));
  const folders = user.role === "admin" && req.nextUrl.searchParams.get("for") === "folders";
  const back = new URL(user.role === "admin" ? `/connections/${c.id}?tab=${folders ? "settings" : "nextcloud"}` : "/portal", base);
  if (!folders && getTransfer(c.id)?.state !== "waiting") return NextResponse.redirect(back);
  try { return NextResponse.redirect(await (folders ? startLookup(c) : startLogin(c))); }
  catch (e) {
    back.searchParams.set("login", "failed");
    console.error("nextcloud login:", e instanceof Error ? e.message : e);
    return NextResponse.redirect(back);
  }
}
