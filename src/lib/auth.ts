import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";

export type User = {
  id: number;
  name: string;
  username: string;
  role: "owner" | "employee";
  pay_type: string;
  hourly_rate: number;
  per_can_rate: number;
  active: boolean;
  phone: string | null;
};

const COOKIE = "crm_session";

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET is not set");
  return new TextEncoder().encode(s);
}

export async function startSession(userId: number) {
  const token = await new SignJWT({ uid: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("60d")
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 60,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    const sql = await db();
    const [u] = await sql<User[]>`select id, name, username, role, pay_type, hourly_rate, per_can_rate, active, phone from users where id = ${Number(payload.uid)}`;
    if (!u || !u.active) return null;
    return u;
  } catch {
    return null;
  }
}

export async function requireUser() {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}

export async function requireOwner() {
  const u = await requireUser();
  if (u.role !== "owner") redirect("/");
  return u;
}
