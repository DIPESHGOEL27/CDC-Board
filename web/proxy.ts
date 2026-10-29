import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

// Cookie presence only (cheap, no DB). Pages and route handlers do the real session check.
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    const next = `${request.nextUrl.pathname}${request.nextUrl.search}`;
    return NextResponse.redirect(new URL(`/sign-in?next=${encodeURIComponent(next)}`, request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    // Everything except public pages, API routes (they authenticate themselves), the auth
    // callback, the extension connect flow, PWA files and static assets.
    "/((?!sign-in|privacy|api/|extension/connect|sw\\.js|manifest\\.webmanifest|icons/|_next/|favicon\\.ico).*)",
  ],
};
