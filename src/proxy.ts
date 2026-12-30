import { NextResponse, type NextRequest } from "next/server";
import { readSession, SESSION } from "./lib/session.ts";

export function proxy(req: NextRequest) {
  if (readSession(req.cookies.get(SESSION)?.value)) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", process.env.APP_URL || req.url));
}
export const config = { matcher: ["/((?!_next/|login$|invite/|favicon.ico|icon.svg).*)"] };
