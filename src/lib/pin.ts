import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { db } from "./db";

/**
 * Owner PIN: a 4-digit code kept in the PIN environment variable. When it is set, changing an employee's
 * or a customer's details needs the PIN first. Entering it unlocks editing for UNLOCK_MINUTES on that device.
 */
const COOKIE = "edit_ok";
export const UNLOCK_MINUTES = 15;
const MAX_TRIES = 5;
const LOCK_MINUTES = 15;

function pin(): string | null {
  const p = (process.env.PIN ?? process.env.pin ?? process.env.Pin ?? "").trim();
  return /^\d{4}$/.test(p) ? p : null;
}
function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET is not set");
  return new TextEncoder().encode(s);
}

/** True when a PIN is configured, so edits are locked until it is entered. */
export function pinOn(): boolean {
  return pin() !== null;
}

/** May this signed-in owner change employee and customer details right now? Always true when no PIN is set. */
export async function editUnlocked(userId: number): Promise<boolean> {
  if (!pinOn()) return true;
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, secret());
    return payload.edit === true && payload.uid === userId;
  } catch {
    return false;
  }
}

/** Owner-only controls (stop switches, the failures list, the admin page) need a PIN to exist AND to have been entered. */
export async function ownerControlsOpen(userId: number): Promise<boolean> {
  return pinOn() && (await editUnlocked(userId));
}

/** Compare a typed PIN with the real one. Five wrong tries under the same key locks that key for 15 minutes. */
export async function tryPin(key: string, typed: string): Promise<{ ok?: true; error?: string }> {
  const real = pin();
  if (!real) return { error: "No owner PIN is set yet. Add PIN in Vercel first." };
  const sql = await db();
  const [r] = await sql<{ value: string }[]>`select value from settings where key = ${key}`;
  let tries: { n: number; at: number } = { n: 0, at: 0 };
  try { if (r) tries = JSON.parse(r.value); } catch { /* start over */ }
  if (Date.now() - tries.at > LOCK_MINUTES * 60_000) tries = { n: 0, at: 0 };
  if (tries.n >= MAX_TRIES) return { error: `Too many wrong tries. Try again in ${Math.max(1, Math.ceil((tries.at + LOCK_MINUTES * 60_000 - Date.now()) / 60_000))} minutes.` };
  let same = typed.length === real.length ? 0 : 1;
  for (let i = 0; i < real.length; i++) same |= real.charCodeAt(i) ^ (typed.charCodeAt(i) || 0);
  if (same !== 0) {
    const next = JSON.stringify({ n: tries.n + 1, at: Date.now() });
    await sql`insert into settings (key, value) values (${key}, ${next}) on conflict (key) do update set value = excluded.value`;
    const left = MAX_TRIES - tries.n - 1;
    return { error: left > 0 ? `Wrong PIN. ${left} ${left === 1 ? "try" : "tries"} left.` : `Wrong PIN. Locked for ${LOCK_MINUTES} minutes.` };
  }
  await sql`delete from settings where key = ${key}`;
  return { ok: true };
}

/** Check a typed PIN. Five wrong tries locks that account out of trying for 15 minutes. */
export async function unlockWithPin(userId: number, typed: string): Promise<{ ok?: true; error?: string }> {
  if (!pinOn()) return { ok: true };
  const r = await tryPin(`pin_tries:${userId}`, typed);
  if (r.error) return r;
  const token = await new SignJWT({ uid: userId, edit: true }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(`${UNLOCK_MINUTES}m`).sign(secret());
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: UNLOCK_MINUTES * 60 });
  return { ok: true };
}

export async function lockEditing() {
  (await cookies()).delete(COOKIE);
}

export const PIN_NEEDED = "Enter the owner PIN first.";
