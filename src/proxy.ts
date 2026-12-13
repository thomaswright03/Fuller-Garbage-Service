import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Two front doors: /login for door knocking and owners, /crew/login for the can crew.
 * /crew requests are tagged so the server reads the crew sign-in for them.
 */
export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const crew = path === "/crew" || path.startsWith("/crew/");
  // Crew-only dev server (CREW_HOME=1): the root address opens the crew side.
  if (path === "/" && process.env.CREW_HOME === "1") return NextResponse.redirect(new URL("/crew", req.url));
  if (crew) {
    const signedIn = req.cookies.has("crew_session") || req.cookies.has("crm_session");
    if (!signedIn && path !== "/crew/login") return NextResponse.redirect(new URL("/crew/login", req.url));
    const h = new Headers(req.headers);
    h.set("x-crm-side", "crew");
    return NextResponse.next({ request: { headers: h } });
  }
  const h = new Headers(req.headers);
  h.delete("x-crm-side");
  if (!req.cookies.has("crm_session") && !path.startsWith("/login")) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next({ request: { headers: h } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|manifest).*)"],
};
