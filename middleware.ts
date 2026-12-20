import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, apiKeyOk, authEnabled, sessionToken } from "./lib/auth";

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/login") || pathname.startsWith("/api/login") || pathname.startsWith("/api/mcp")) return NextResponse.next();
  if (!authEnabled()) return NextResponse.next();

  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (apiKeyOk(bearer)) return NextResponse.next();
  if (req.cookies.get(SESSION_COOKIE)?.value === (await sessionToken())) return NextResponse.next();

  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!_next/|favicon.ico|icon.svg).*)"] };
