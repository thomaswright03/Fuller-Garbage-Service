"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { unlockWithPin } from "@/lib/pin";
import { endSession, portalPaths, requireOwner, requireUser, startSession } from "@/lib/auth";
import { n, s, type FormState } from "./shared";

/* Signing in and out, and each person's own profile. */

export async function setupOwner(_: FormState, f: FormData): Promise<FormState> {
  const sql = await db();
  const [{ count }] = await sql<{ count: number }[]>`select count(*)::int as count from users`;
  if (count > 0) return { error: "Setup is already done. Log in instead." };
  const code = process.env.SETUP_CODE;
  if (!code || s(f, "code") !== code) return { error: "Wrong setup code." };
  const name = s(f, "name"), username = s(f, "username")?.toLowerCase(), password = s(f, "password");
  if (!name || !username || !password) return { error: "Fill in every field." };
  if (password.length < 6) return { error: "Password needs at least 6 characters." };
  const hash = await bcrypt.hash(password, 10);
  const [u] = await sql<{ id: number }[]>`insert into users (name, first_name, username, password_hash, role, pay_type) values (${name}, ${name}, ${username}, ${hash}, 'owner', 'none') returning id`;
  await startSession(u.id);
  redirect("/");
}

export async function login(_: FormState, f: FormData): Promise<FormState> {
  const sql = await db();
  const username = s(f, "username")?.toLowerCase(), password = s(f, "password");
  if (!username || !password) return { error: "Enter your username and password." };
  const [u] = await sql<{ id: number; password_hash: string; active: boolean; role: string }[]>`select id, password_hash, active, role from users where username = ${username} order by role = 'employee' limit 1`;
  if (!u || !u.active || !(await bcrypt.compare(password, u.password_hash))) return { error: "Wrong username or password." };
  // Right password on the other job's page: sign them in where they belong instead of sending them away.
  if (u.role === "employee") { await startSession(u.id, "crew"); redirect("/crew"); }
  if (u.role === "owner") { await startSession(u.id, "owner"); redirect("/owner"); }
  await startSession(u.id);
  redirect("/");
}

/** Owner sign-in (/owner/login on the owner portal). Owners only; its own session. */
export async function ownerLogin(_: FormState, f: FormData): Promise<FormState> {
  const sql = await db();
  const username = s(f, "username")?.toLowerCase(), password = s(f, "password");
  if (!username || !password) return { error: "Enter your username and password." };
  const [u] = await sql<{ id: number; password_hash: string; active: boolean; role: string }[]>`select id, password_hash, active, role from users where username = ${username} order by role = 'owner' desc limit 1`;
  if (!u || !u.active || !(await bcrypt.compare(password, u.password_hash))) return { error: "Wrong username or password." };
  if (u.role !== "owner") return { error: "This login is for owners." };
  await startSession(u.id, "owner");
  redirect("/owner");
}

/** Can crew sign-in (/crew/login). Its own session, separate from the door knocking one. */
export async function crewLogin(_: FormState, f: FormData): Promise<FormState> {
  const sql = await db();
  const username = s(f, "username")?.toLowerCase(), password = s(f, "password");
  if (!username || !password) return { error: "Enter your username and password." };
  const [u] = await sql<{ id: number; password_hash: string; active: boolean; role: string }[]>`select id, password_hash, active, role from users where username = ${username} order by role = 'knocker' limit 1`;
  if (!u || !u.active || !(await bcrypt.compare(password, u.password_hash))) return { error: "Wrong username or password." };
  if (u.role === "knocker") { await startSession(u.id); redirect("/"); }
  if (u.role === "owner") { await startSession(u.id, "owner"); redirect("/owner"); }
  await startSession(u.id, "crew");
  redirect("/crew");
}

export async function logout() {
  const { login } = await portalPaths();
  await endSession();
  redirect(login);
}

/** Saves the signed-in person's profile picture (a small JPEG made in the browser), or clears it. */
export async function saveAvatar(dataUrl: string | null): Promise<{ ok?: boolean; error?: string }> {
  const me = await requireUser();
  if (dataUrl !== null) {
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) return { error: "That picture didn't work. Try a JPG or PNG." };
    if (dataUrl.length > 400_000) return { error: "That picture is too big." };
  }
  const sql = await db();
  await sql`update users set avatar=${dataUrl} where id=${me.id}`;
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Saves the signed-in person's nickname and whether the leaderboard shows it. */
export async function saveNickname(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  if (me.role === "employee") return { error: "Nicknames are only for the door knocking leaderboard." };
  const nick = (s(f, "nickname") ?? "").replace(/\s+/g, " ").slice(0, 40);
  if (nick.length > 15) return { error: "Keep the nickname to 15 characters or fewer." };
  const use = !!nick && f.get("use_nickname") === "on";
  const sql = await db();
  if (nick) {
    const [taken] = await sql`select 1 from users where (lower(nickname) = lower(${nick}) or lower(name) = lower(${nick}) or lower(username) = lower(${nick})) and id <> ${me.id}`;
    if (taken) return { error: `"${nick}" is already taken. Try another nickname.` };
  }
  try {
    await sql`update users set nickname=${nick || null}, use_nickname=${use} where id=${me.id}`;
  } catch {
    return { error: `"${nick}" is already taken. Try another nickname.` };
  }
  revalidatePath("/", "layout");
  return { ok: use ? "Saved. The leaderboard shows your nickname." : nick ? "Nickname saved. The leaderboard still shows your name." : "Nickname cleared." };
}

export async function changePassword(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const sql = await db();
  const cur = s(f, "current"), next = s(f, "next");
  if (!cur || !next) return { error: "Fill in both fields." };
  if (next.length < 6) return { error: "New password needs at least 6 characters." };
  const [u] = await sql<{ password_hash: string }[]>`select password_hash from users where id = ${me.id}`;
  if (!(await bcrypt.compare(cur, u.password_hash))) return { error: "Current password is wrong." };
  // Someone with both jobs has one password for both login pages.
  await sql`update users set password_hash = ${await bcrypt.hash(next, 10)} where id = ${me.id} or twin_id = ${me.id}`;
  return { ok: "Password changed." };
}

export async function savePayoutHandle(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const sql = await db();
  await sql`update users set payout_method=${s(f, "payout_method")}, payout_handle=${s(f, "payout_handle")} where id=${me.id}`;
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}

/** Owner portal Profile: the signed-in owner updates their own name, contact and payout details. */
export async function saveMyInfo(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireOwner();
  const sql = await db();
  const name = s(f, "name");
  if (!name) return { error: "Name can't be empty." };
  await sql`update users set first_name = case when name is distinct from ${name.slice(0, 80)} then ${name.slice(0, 80)} else first_name end,
    last_name = case when name is distinct from ${name.slice(0, 80)} then '' else last_name end,
    name = ${name.slice(0, 80)}, phone = ${s(f, "phone")}, email = ${s(f, "email")},
    payout_method = ${s(f, "payout_method")}, payout_handle = ${s(f, "payout_handle")} where id = ${me.id}`;
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}

/** Owner portal Profile: an owner's own pay for crew work and door knocking they do themselves ("Work as me"). */
export async function saveMyPlans(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireOwner();
  const sql = await db();
  const pay = s(f, "pay_type") || "none";
  if (!["none", "per_zone", "per_can", "hourly"].includes(pay)) return { error: "Pick how you're paid for crew work." };
  const nums = ["hourly_rate", "per_can_rate", "knock_first", "royalty_monthly"].map((k) => n(f, k) ?? 0);
  if (nums.some((x) => x < 0)) return { error: "Pay can't be negative." };
  const [hourly, perHouse, first, monthly] = nums;
  await sql`update users set pay_type = ${pay}, hourly_rate = ${pay === "hourly" ? hourly : 0}, per_can_rate = ${pay === "per_can" ? perHouse : 0},
    knock_first = ${first}, royalty_monthly = ${monthly} where id = ${me.id}`;
  revalidatePath("/", "layout");
  return { ok: "Saved. Work you do from Work as me is paid on these plans in Payouts." };
}

/** Owner PIN: unlock changing employee and customer details on this device for a few minutes. */
export async function unlockEditing(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireOwner();
  const r = await unlockWithPin(me.id, (s(f, "pin") ?? "").replace(/\D/g, ""));
  if (r.error) return { error: r.error };
  revalidatePath("/", "layout");
  return { ok: "Unlocked." };
}
