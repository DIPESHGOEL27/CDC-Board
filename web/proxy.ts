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
    // Everything except public pages (sign-in, privacy, support: the Chrome Web Store links to the last two; guide:
    // the setup guide shared in WhatsApp groups),
    // API routes (they authenticate themselves), the auth callback, the extension connect flow, PWA files and
    // static assets.
    "/((?!sign-in|privacy|support|guide|api/|extension/connect|sw\\.js|manifest\\.webmanifest|icons/|_next/|favicon\\.ico).*)",
  ],
};
