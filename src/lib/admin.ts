import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { timingSafeEqual } from "node:crypto";
import { db } from "./db";

/**
 * The admin sign-in for the status page at /admin. It is separate from every portal: its own accounts
 * (admin_users), its own session, and it always asks for the owner PIN as well, so only the PIN holder
 * can make an account or sign in (Thomas, 2026-12-14).
 */
const COOKIE = "admin_session";
const HOURS = 12;

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET is not set");
  return new TextEncoder().encode(s);
}

export type Admin = { id: number; username: string };

export async function adminCount(): Promise<number> {
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from admin_users`;
  return n;
}

export async function startAdminSession(id: number) {
  const token = await new SignJWT({ aid: id }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(`${HOURS}h`).sign(secret());
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/admin", maxAge: HOURS * 3600 });
}

export async function endAdminSession() {
  (await cookies()).set(COOKIE, "", { path: "/admin", maxAge: 0 });
}

/** The signed-in admin, or null. A database problem is thrown, not treated as signed out. */
export async function currentAdmin(): Promise<Admin | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  let id: number;
  try {
    id = Number((await jwtVerify(token, secret())).payload.aid);
  } catch {
    return null;
  }
  if (!Number.isFinite(id)) return null;
  const sql = await db();
  const [a] = await sql<Admin[]>`select id, username from admin_users where id = ${id}`;
  return a ?? null;
}

/** The read-only token a monitoring tool sends to /admin/status.json. Off until ADMIN_STATUS_TOKEN is set (16+ characters). */
export function tokenOk(header: string | null): boolean {
  const real = (process.env.ADMIN_STATUS_TOKEN || "").trim();
  const m = /^Bearer\s+(.+)$/i.exec(header || "");
  if (real.length < 16 || !m) return false;
  const a = Buffer.from(m[1].trim()), b = Buffer.from(real);
  return a.length === b.length && timingSafeEqual(a, b);
}
