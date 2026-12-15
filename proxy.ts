import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, authEnabled, validSession } from "@/lib/auth";

/** With APP_PASSWORD set (the live app), every page and API call needs a signed-in session; see lib/auth.ts. */
export function proxy(req: NextRequest) {
  if (!authEnabled || validSession(req.cookies.get(COOKIE)?.value)) return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const login = new URL("/login", req.url);
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  // everything except the sign-in page and its API, Next.js files and the app icons
  matcher: ["/((?!login|api/auth|_next/static|_next/image|icon.svg).*)"],
};
