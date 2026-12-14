import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";

export type User = {
  id: number;
  name: string;
  username: string;
  /** owner: has equity, sees everything. knocker: door knocking section only. employee: can crew. */
  role: "owner" | "knocker" | "employee";
  pay_type: string;
  hourly_rate: number;
  per_can_rate: number;
  active: boolean;
  phone: string | null;
  knock_goal: number;
  royalty_monthly: number;
  payout_method: string | null;
  /** Profile picture as a small JPEG data URL, or null for initials. */
  avatar?: string | null;
  /** Optional name for the leaderboard, shown only when use_nickname is on. */
  nickname?: string | null;
  use_nickname?: boolean;
  created_at?: Date;
  payout_handle: string | null;
};

/**
 * Three portals, three sign-ins: door knocking (/login), can crew (/crew/login) and owners (/owner/login,
 * served as its own site: the owner. subdomain, or a dev server started with PORTAL=owner).
 */
const MAIN_COOKIE = "crm_session";
const CREW_COOKIE = "crew_session";
const OWNER_COOKIE = "owner_session";

export type Side = "main" | "crew" | "owner";

/** Which portal this request belongs to (the proxy tags it), including server actions posted from it. */
export async function portalSide(): Promise<Side> {
  const h = (await headers()).get("x-crm-side");
  return h === "crew" || h === "owner" ? h : "main";
}

/** True on /crew pages of the crew portal. */
export async function isCrewSide(): Promise<boolean> {
  return (await portalSide()) === "crew";
}

/** An owner using the door knocker or can crew portal as themselves (owner portal tabs). */
export async function isOwnerView(): Promise<boolean> {
  return (await headers()).get("x-owner-view") === "1";
}

/** True anywhere on the owner portal. */
export async function isOwnerSide(): Promise<boolean> {
  return (await portalSide()) === "owner";
}

/** Where this portal's sign-in page and home are. */
export async function portalPaths(): Promise<{ login: string; home: string }> {
  const s = await portalSide();
  return s === "owner" ? { login: "/owner/login", home: "/owner" } : s === "crew" ? { login: "/crew/login", home: "/crew" } : { login: "/login", home: "/" };
}

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET is not set");
  return new TextEncoder().encode(s);
}

export async function startSession(userId: number, side: Side = "main") {
  const token = await new SignJWT({ uid: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("60d")
    .sign(secret());
  // One-time flag: play the logo splash on the next page (Splash clears it).
  (await cookies()).set("splash", "1", { path: "/", maxAge: 120, sameSite: "lax" });
  (await cookies()).set(side === "crew" ? CREW_COOKIE : side === "owner" ? OWNER_COOKIE : MAIN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 60,
  });
}

/** Signs out of the side this request is on. An owner who reached the crew side through the main sign-in is signed out of both. */
export async function endSession() {
  const jar = await cookies();
  if (await isOwnerSide()) jar.delete(OWNER_COOKIE);
  else if (await isCrewSide()) {
    const viaMain = !(await userFrom(CREW_COOKIE)) && (await userFrom(MAIN_COOKIE))?.role === "owner";
    jar.delete(CREW_COOKIE);
    if (viaMain) jar.delete(MAIN_COOKIE);
  } else jar.delete(MAIN_COOKIE);
}

async function userFrom(cookie: string): Promise<User | null> {
  const token = (await cookies()).get(cookie)?.value;
  if (!token) return null;
  // Only a bad or expired sign-in means "signed out". A database problem is thrown, so the person sees
  // "can't reach the server" and stays signed in, instead of being sent to the sign-in page.
  let uid: number;
  try {
    uid = Number((await jwtVerify(token, secret())).payload.uid);
  } catch {
    return null;
  }
  const sql = await db();
  const [u] = await sql<User[]>`select id, name, username, role, pay_type, hourly_rate, per_can_rate, active, phone, knock_goal, royalty_monthly, payout_method, payout_handle, avatar, nickname, use_nickname, created_at from users where id = ${uid}`;
  if (!u || !u.active) return null;
  return u;
}

/** An owner signed in through the knocker or crew page (older sign-ins), if any. */
export async function ownerFromOtherSides(): Promise<User | null> {
  for (const c of [MAIN_COOKIE, CREW_COOKIE]) {
    const u = await userFrom(c);
    if (u?.role === "owner") return u;
  }
  return null;
}

/**
 * The signed-in person for this side. Crew side: the crew sign-in (crew or owner), or an owner already
 * signed in on the main side. Main side: the main sign-in only.
 */
export async function currentUser(): Promise<User | null> {
  if (await isOwnerSide()) {
    const o = await userFrom(OWNER_COOKIE);
    return o?.role === "owner" ? o : null;
  }
  if (await isCrewSide()) {
    const c = await userFrom(CREW_COOKIE);
    if (c && (c.role === "employee" || c.role === "owner")) return c;
    const m = await userFrom(MAIN_COOKIE);
    return m?.role === "owner" ? m : null;
  }
  return userFrom(MAIN_COOKIE);
}

export async function requireUser() {
  const u = await currentUser();
  if (!u) redirect((await portalPaths()).login);
  return u;
}

export async function requireOwner() {
  const u = await requireUser();
  if (u.role !== "owner") redirect((await portalPaths()).home);
  return u;
}

/** Owners and door knockers. */
export async function requireKnocking() {
  const u = await requireUser();
  if (u.role !== "owner" && u.role !== "knocker") redirect("/");
  return u;
}

/** Owners and can crew (everyone but door knockers). */
export async function requireCrew() {
  const u = await requireUser();
  if (u.role === "knocker") redirect("/knock");
  return u;
}

export const ROLE_LABEL: Record<string, string> = { owner: "Owner", knocker: "Door knocker", employee: "Can crew" };
