"use server";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { adminCount, endAdminSession, startAdminSession } from "@/lib/admin";
import { tryPin } from "@/lib/pin";

type State = { error?: string; username?: string } | undefined;
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/**
 * Admin sign-in for the status page. Username, password and the owner PIN, every time. The very first
 * visit creates the one admin account the same way. Wrong PINs lock the page for 15 minutes after five tries.
 */
export async function adminSignIn(_: State, f: FormData): Promise<State> {
  const r = await signIn(f);
  // Hand the username back so a wrong PIN or password doesn't mean typing it again.
  return r ? { ...r, username: text(f, "username") } : r;
}

async function signIn(f: FormData): Promise<State> {
  const username = text(f, "username").toLowerCase(), password = text(f, "password"), pin = text(f, "pin").replace(/\D/g, "");
  if (!username || !password || !pin) return { error: "Enter the username, the password and the owner PIN." };
  const checked = await tryPin("pin_tries:admin", pin);
  if (checked.error) return { error: checked.error };
  const sql = await db();
  let id: number;
  if ((await adminCount()) === 0) {
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) return { error: "Pick a username of 3 to 30 letters or numbers." };
    if (password.length < 10) return { error: "The password needs at least 10 characters." };
    const hash = await bcrypt.hash(password, 10);
    const made = await sql<{ id: number }[]>`insert into admin_users (username, password_hash) select ${username}, ${hash} where not exists (select 1 from admin_users) returning id`;
    if (!made.length) return { error: "An admin account was just made. Sign in with it." };
    id = made[0].id;
  } else {
    const [a] = await sql<{ id: number; password_hash: string }[]>`select id, password_hash from admin_users where username = ${username}`;
    if (!a || !(await bcrypt.compare(password, a.password_hash))) return { error: "Wrong username or password." };
    id = a.id;
  }
  await startAdminSession(id);
  redirect("/admin");
}

export async function adminSignOut() {
  await endAdminSession();
  redirect("/admin/login");
}
