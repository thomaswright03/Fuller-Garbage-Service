"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { PIN_NEEDED, editUnlocked } from "@/lib/pin";
import { isOwnerSide, requireOwner, startSession } from "@/lib/auth";
import { todayISO } from "@/lib/util";
import { n, s, type FormState, type InviteInput } from "./shared";

/* Employees and their sign-up links. */

export async function saveEmployee(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireOwner();
  const sql = await db();
  const id = n(f, "id");
  if (id && !(await editUnlocked(me.id))) return { error: PIN_NEEDED };
  const first = (s(f, "first_name") ?? "").trim().slice(0, 40), last = (s(f, "last_name") ?? "").trim().slice(0, 40);
  const name = `${first} ${last}`.trim(), username = s(f, "username")?.toLowerCase(), password = s(f, "password");
  if (!first || !username) return { error: "First name and username are required." };
  // New people need both names. People from before may still have an empty last name.
  if (!id && !last) return { error: "Add their last name too." };
  if (!id && (!password || password.length < 6)) return { error: "Give them a password with at least 6 characters." };
  const [was] = id ? await sql<{ role: string; twin_id: number | null }[]>`select role, twin_id from users where id = ${id}` : [];
  const [dupe] = await sql`select id from users where username=${username} and id <> ${id ?? 0} and id <> ${was?.twin_id ?? 0}`;
  if (dupe) return { error: "That username is taken." };
  // The job is fixed once a profile exists (it decides which login page and portal they use).
  const role = was?.role ?? (["owner", "knocker"].includes(s(f, "role") ?? "") ? s(f, "role")! : "employee");
  const row = {
    name, first_name: first, last_name: last, username, phone: s(f, "phone"),
    email: s(f, "email"), payout_method: s(f, "payout_method"), payout_handle: s(f, "payout_handle"),
    ...(/^\d{4}-\d{2}-\d{2}$/.test(s(f, "hired_on") ?? "") ? { hired_on: s(f, "hired_on") } : {}),
    role,
    pay_type: role === "knocker" ? "none" : s(f, "pay_type") ?? "per_can",
    royalty_monthly: n(f, "royalty_monthly") ?? 0,
    knock_first: n(f, "knock_first") ?? null,
    knock_goal: n(f, "knock_goal") ?? 30,
    hourly_rate: n(f, "hourly_rate") ?? 0,
    per_can_rate: n(f, "per_can_rate") ?? 0,
  };
  let uid = id;
  if (id) {
    await sql`update users set ${sql(row)} where id=${id}`;
    if (password) {
      if (password.length < 6) return { error: "Password needs at least 6 characters." };
      await sql`update users set password_hash=${await bcrypt.hash(password, 10)} where id=${id} or twin_id=${id}`;
    }
    // Their other job's profile keeps the same name, username and phone.
    await sql`update users set name = ${name}, first_name = ${first}, last_name = ${last}, username = ${username}, phone = ${s(f, "phone")}, email = ${s(f, "email")},
      payout_method = ${s(f, "payout_method")}, payout_handle = ${s(f, "payout_handle")} where twin_id = ${id}`;
  } else {
    const [u] = await sql<{ id: number }[]>`insert into users ${sql({ ...row, password_hash: await bcrypt.hash(password!, 10) })} returning id`;
    uid = u.id;
  }
  // zone assignments
  const zones = await sql<{ id: number }[]>`select id from zones`;
  await sql`delete from employee_zones where user_id=${uid}`;
  for (const z of zones) {
    if (f.get(`zone_${z.id}`) === "on") {
      await sql`insert into employee_zones (user_id, zone_id, flat_rate) values (${uid}, ${z.id}, ${n(f, `zone_rate_${z.id}`)})`;
    }
  }
  revalidatePath("/", "layout");
  redirect(`${(await isOwnerSide()) ? "/owner/people" : "/team"}/${uid}?saved=1`);
}

export async function setEmployeeActive(f: FormData) {
  const me = await requireOwner();
  const sql = await db();
  const id = n(f, "id");
  if (id === me.id) return;
  if (!(await editUnlocked(me.id))) return;
  await sql`update users set active=${f.get("active") === "1"} where id=${id}`;
  revalidatePath("/", "layout");
}

/** Owner: make a one-time sign-up link (good for 7 days) for a new can crew member or door knocker. */
export async function createInvite(i: InviteInput): Promise<{ token?: string; error?: string }> {
  const me = await requireOwner();
  const sql = await db();
  const role = i.role === "knocker" ? "knocker" : i.role === "owner" ? "owner" : "employee";
  const name = (i.name || "").trim().slice(0, 80);
  const equity = role === "owner" && i.equity != null && String(i.equity) !== "" ? Number(i.equity) : null;
  if (equity != null && (!(equity >= 0) || equity > 100)) return { error: "Ownership % must be 0 to 100." };
  if (!name) return { error: "Type their name." };
  const rate = Number(i.rate) || 0, first = Number(i.first) || 0, monthly = Number(i.monthly) || 0;
  if (rate < 0 || first < 0 || monthly < 0) return { error: "Pay can't be negative." };
  const pay = role !== "employee" ? "none" : ["per_zone", "per_can", "hourly", "flat_zone"].includes(i.pay_type) ? i.pay_type : "per_zone";
  const { randomBytes } = await import("node:crypto");
  const token = randomBytes(18).toString("base64url");
  await sql`insert into invites (token, role, name, phone, email, pay_type, hourly_rate, per_can_rate, royalty_monthly, knock_first, zone_ids, turf_ids, note, created_by, equity_pct)
    values (${token}, ${role}, ${name}, ${(i.phone || "").trim() || null}, ${(i.email || "").trim() || null}, ${pay},
      ${pay === "hourly" ? rate : 0}, ${pay === "per_can" ? rate : 0}, ${role === "knocker" ? monthly : 0}, ${role === "knocker" ? first : 0},
      ${(i.zone_ids || []).map(Number).filter(Boolean)}, ${(i.turf_ids || []).map(Number).filter(Boolean)}, ${(i.note || "").trim() || null}, ${me.id}, ${equity})`;
  revalidatePath("/owner/people");
  return { token };
}

export async function revokeInvite(id: number) {
  await requireOwner();
  const sql = await db();
  await sql`update invites set revoked_at = now() where id = ${id} and used_at is null`;
  revalidatePath("/owner/people");
}

/** New hire: fill in the sign-up link. Creates their account with the role and pay the owner set, then signs them in. */
export async function acceptInvite(_: FormState, f: FormData): Promise<FormState> {
  const sql = await db();
  const token = s(f, "token") || "";
  const [inv] = await sql<{ id: number; role: string; pay_type: string; hourly_rate: number; per_can_rate: number; royalty_monthly: number; knock_first: number; zone_ids: number[]; turf_ids: number[]; equity_pct: number | null }[]>`
    select id, role, pay_type, hourly_rate, per_can_rate, royalty_monthly, knock_first, zone_ids, turf_ids, equity_pct from invites
    where token = ${token} and used_at is null and revoked_at is null and expires_at > now()`;
  if (!inv) return { error: "This link has expired or was already used. Ask for a new one." };
  const first = (s(f, "first_name") ?? "").trim().slice(0, 40), last = (s(f, "last_name") ?? "").trim().slice(0, 40);
  const name = `${first} ${last}`.trim(), username = s(f, "username")?.toLowerCase().replace(/\s+/g, ""), password = s(f, "password");
  if (!first || !last) return { error: "Add your first and last name." };
  const phone = s(f, "phone"), email = s(f, "email"), method = s(f, "payout_method"), handle = s(f, "payout_handle");
  const owner = inv.role === "owner";
  if (!name || !username || !password || !phone || (!owner && (!method || !handle))) return { error: "Fill in every field." };
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) return { error: "Username: 3 to 30 letters or numbers, no spaces." };
  if (password.length < 6) return { error: "Password needs at least 6 characters." };
  if (password !== s(f, "password2")) return { error: "The two passwords don't match." };
  const [taken] = await sql`select 1 from users where username = ${username}`;
  if (taken) return { error: "That username is taken. Try another." };
  const hash = await bcrypt.hash(password, 10);
  let uid = 0;
  try {
    await sql.begin(async (tx) => {
      const [used] = await tx`update invites set used_at = now() where id = ${inv.id} and used_at is null returning id`;
      if (!used) throw new Error("used");
      const [u] = await tx<{ id: number }[]>`insert into users (name, first_name, last_name, username, password_hash, role, phone, email, pay_type, hourly_rate, per_can_rate, royalty_monthly, knock_first, payout_method, payout_handle, hired_on)
        values (${name}, ${first}, ${last}, ${username}, ${hash}, ${inv.role}, ${phone}, ${email}, ${inv.pay_type}, ${inv.hourly_rate}, ${inv.per_can_rate}, ${inv.royalty_monthly}, ${inv.role === "knocker" ? inv.knock_first : null}, ${method}, ${handle}, ${todayISO()}) returning id`;
      uid = u.id;
      await tx`update invites set user_id = ${u.id} where id = ${inv.id}`;
      for (const z of inv.zone_ids || []) await tx`insert into employee_zones (user_id, zone_id) values (${u.id}, ${z}) on conflict do nothing`;
      for (const t of inv.turf_ids || []) await tx`insert into knocker_turfs (user_id, turf_id) values (${u.id}, ${t}) on conflict do nothing`;
    });
  } catch {
    return { error: "This link was just used. Ask for a new one." };
  }
  revalidatePath("/owner/people");
  if (owner) await sql`update users set equity_pct = ${inv.equity_pct} where id = ${uid}`;
  await startSession(uid, inv.role === "employee" ? "crew" : owner ? "owner" : "main");
  redirect(inv.role === "employee" ? "/crew" : owner ? "/owner" : "/");
}

/**
 * Someone who does both jobs: make their second profile (door knocker <-> can crew) with the same username and
 * password, so one login works on both login pages. Each profile has its own pay, zones or areas, and history.
 */
export async function addOtherJob(f: FormData) {
  await requireOwner();
  const sql = await db();
  const id = Number(f.get("id"));
  const [u] = await sql<{ id: number; role: string; twin_id: number | null; username: string }[]>`select id, role, twin_id, username from users where id = ${id}`;
  if (!u || (u.role !== "knocker" && u.role !== "employee") || u.twin_id) redirect(`/owner/people/${id}`);
  const other = u.role === "knocker" ? "employee" : "knocker";
  const [clash] = await sql<{ id: number }[]>`select id from users where username = ${u.username} and id <> ${u.id}`;
  if (clash) redirect(`/owner/people/${clash.id}`);
  const twin = await sql.begin(async (tx) => {
    const [n] = await tx<{ id: number }[]>`
      insert into users (name, first_name, last_name, username, password_hash, role, phone, email, payout_method, payout_handle, avatar, hired_on, pay_type, knock_first, royalty_monthly, twin_id)
      select name, first_name, last_name, username, password_hash, ${other}, phone, email, payout_method, payout_handle, avatar, current_date,
        ${other === "employee" ? "per_zone" : "none"}, ${other === "knocker" ? 10 : null}, 0, id from users where id = ${u.id} returning id`;
    await tx`update users set twin_id = ${n.id} where id = ${u.id}`;
    return n.id;
  });
  revalidatePath("/", "layout");
  redirect(`/owner/people/${twin}?saved=1`);
}
