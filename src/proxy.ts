import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Two front doors: /login for door knocking and owners, /crew/login for the can crew.
 * /crew requests are tagged so the server reads the crew sign-in for them.
 */
/** The owner portal is its own site: the owner. subdomain, or a dev server started with PORTAL=owner. */
function isOwnerPortal(req: NextRequest) {
  return process.env.PORTAL === "owner" || (req.headers.get("host") || "").startsWith("owner.");
}

export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (isOwnerPortal(req)) {
    if (path === "/") return NextResponse.redirect(new URL("/owner", req.url));
    if (!req.cookies.has("owner_session") && path !== "/owner/login") return NextResponse.redirect(new URL("/owner/login", req.url));
    const h = new Headers(req.headers);
    h.set("x-crm-side", "owner");
    return NextResponse.next({ request: { headers: h } });
  }
  // Owner pages only exist on the owner portal.
  if (path === "/owner" || path.startsWith("/owner/")) return NextResponse.redirect(new URL("/login", req.url));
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
