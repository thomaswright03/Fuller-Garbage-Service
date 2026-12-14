import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Two front doors: /login for door knocking and owners, /crew/login for the can crew.
 * /crew requests are tagged so the server reads the crew sign-in for them.
 */
/** The owner portal is its own site: the owner. subdomain, or a dev server started with PORTAL=owner. */
function ownSite(req: NextRequest) {
  return process.env.PORTAL === "owner" || (req.headers.get("host") || "").startsWith("owner.");
}
/**
 * On the shared site (one Vercel domain) the owner portal lives under /owner, and an owner who tapped
 * "Door Knocker" or "Can Crew" stays in it (owner_view cookie) until they go back to an /owner page.
 */
function isOwnerPortal(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (ownSite(req) || path === "/owner" || path.startsWith("/owner/")) return true;
  return req.cookies.has("owner_view") && req.cookies.has("owner_session");
}

export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // New-hire sign-up links are public: the token in the link is the key.
  // The customer portal (/my) has its own sign-in, and Stripe's webhook signs its own requests.
  // The status page (/admin) has its own admin sign-in too.
  if (path === "/admin" || path.startsWith("/admin/") || path.startsWith("/join/") || path === "/to-owner" || path === "/my" || path.startsWith("/my/") || path === "/api/stripe/webhook") {
    const h = new Headers(req.headers);
    h.delete("x-crm-side");
    h.delete("x-owner-view");
    return NextResponse.next({ request: { headers: h } });
  }
  if (isOwnerPortal(req)) {
    // Dashboard is hidden for now: the owner portal opens on Zones.
    if ((path === "/" && ownSite(req)) || path === "/owner") return NextResponse.redirect(new URL("/owner/zones", req.url));
    if (!req.cookies.has("owner_session") && path !== "/owner/login") return NextResponse.redirect(new URL("/owner/login", req.url));
    const h = new Headers(req.headers);
    const isOwnerPath = path === "/owner" || path.startsWith("/owner/");
    // "Door knocker" / "Can crew" tabs: the owner uses that portal as themselves (owner_view cookie).
    const view = isOwnerPath ? null : req.cookies.get("owner_view")?.value;
    const crewPath = path === "/crew" || path.startsWith("/crew/");
    if (view === "crew" && crewPath && req.cookies.has("crew_session")) h.set("x-crm-side", "crew");
    else if (view === "knock" && !crewPath && req.cookies.has("crm_session")) h.delete("x-crm-side");
    else h.set("x-crm-side", "owner");
    if (h.get("x-crm-side") !== "owner") h.set("x-owner-view", "1"); else h.delete("x-owner-view");
    const res = NextResponse.next({ request: { headers: h } });
    // Back on an owner page: leave the knocker/crew view.
    if (isOwnerPath && req.cookies.has("owner_view") && !path.startsWith("/owner/go/")) res.cookies.delete("owner_view");
    return res;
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
    h.delete("x-owner-view");
    return NextResponse.next({ request: { headers: h } });
  }
  const h = new Headers(req.headers);
  h.delete("x-crm-side");
  h.delete("x-owner-view");
  if (!req.cookies.has("crm_session") && !path.startsWith("/login")) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next({ request: { headers: h } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|manifest).*)"],
};
