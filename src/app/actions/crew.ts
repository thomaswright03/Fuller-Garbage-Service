"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { currentUser, requireOwner, requireUser } from "@/lib/auth";
import { after } from "next/server";
import { notifyStop, sendMissedNotices } from "@/lib/customer";
import { purgeOldPhotos } from "@/lib/photos";
import { PROBLEM_KINDS, SKIP_PHOTO_REASONS, addDays, todayISO } from "@/lib/util";
import { photoUrl } from "./shared";

/* The can crew: the done tap, photos, cover and problems. */

/** How long a customer update waits after the crew's tap, so an Undo sends nothing. */
const NOTIFY_DELAY_MS = 20_000;

export async function clock(f: FormData) {
  const me = await requireUser();
  const sql = await db();
  const [open] = await sql<{ id: number }[]>`select id from time_entries where user_id=${me.id} and end_at is null order by start_at desc limit 1`;
  if (f.get("dir") === "in" && !open) await sql`insert into time_entries (user_id) values (${me.id})`;
  if (f.get("dir") === "out" && open) await sql`update time_entries set end_at=now() where id=${open.id}`;
  revalidatePath("/", "layout");
}

const SKIP_REASONS = ["Cans not out", "Gate locked", "No access", "Other"];

/** True when this person may check off this customer's stop on this date (their zone, or moved to them). */
async function canWorkStop(me: { id: number; role: string }, clientId: number, date: string, kind: string) {
  if (me.role === "owner") return true;
  if (me.role !== "employee") return false;
  const today = todayISO();
  if (date !== today && date !== addDays(today, -1)) return false;
  const sql = await db();
  const [r] = await sql<{ ok: boolean }[]>`
    select (a.user_id = ${me.id} or (a.user_id is null and c.zone_id in (select zone_id from employee_zones where user_id = ${me.id}))) as ok
    from clients c left join stop_assignments a on a.client_id = c.id and a.service_date = ${date} and a.kind = ${kind}
    where c.id = ${clientId}`;
  return !!r?.ok;
}

/** Marks a stop done or skipped. Records who did it and when (customer notifications will hang off this later). */
export async function markStop(clientId: number, date: string, kind: "out" | "in", status: "done" | "skipped", reason?: string | null, note?: string | null, photo?: string | null): Promise<{ ok?: boolean; error?: string; at?: string }> {
  const me = await currentUser();
  if (!me) return { error: "You're signed out." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (kind !== "out" && kind !== "in") || (status !== "done" && status !== "skipped")) return { error: "Something went wrong." };
  if (!(await canWorkStop(me, clientId, date, kind))) return { error: "That stop isn't on your route." };
  const why = status === "skipped" ? (SKIP_REASONS.includes(reason || "") ? reason! : "Other") : null;
  const n = (note || "").trim().slice(0, 300) || null;
  if (status === "skipped" && why === "Other" && !n) return { error: "Add a short note so the owner knows what happened." };
  // Done: the photo of the cans where we left them (the customer gets it). Skipped: proof of the gate or blocked spot.
  const pic = photoUrl(photo);
  if (status === "skipped" && SKIP_PHOTO_REASONS.includes(why!) && !pic) return { error: "Take a picture of the gate or blocked spot before skipping." };
  const sql = await db();
  const [c] = await sql<{ cans: number }[]>`select cans from clients where id=${clientId}`;
  if (!c) return { error: "That customer is gone." };
  const [row] = await sql<{ created_at: Date }[]>`
    insert into services (client_id, user_id, service_date, kind, cans, status, skip_reason, note, photo, photo_at)
    values (${clientId}, ${me.id}, ${date}, ${kind}, ${c.cans}, ${status}, ${why}, ${n}, ${pic}, ${pic ? sql`now()` : null})
    on conflict (client_id, service_date, kind) do update
      set user_id = excluded.user_id, status = excluded.status, skip_reason = excluded.skip_reason, note = excluded.note,
        photo = coalesce(excluded.photo, case when excluded.status = services.status then services.photo end),
        photo_at = case when excluded.photo is not null then now() when excluded.status = services.status then services.photo_at end, created_at = now()
    returning created_at`;
  // Tell the customer (email, once per stop). Runs after the crew's tap has been answered.
  // It waits out the Undo window first, and sends nothing if the stop was undone or changed in the meantime.
  const stamp = new Date(row.created_at).toISOString();
  // First it catches up on any earlier stop whose email never went out.
  after(async () => { await purgeOldPhotos(); await sendMissedNotices(); await new Promise((r) => setTimeout(r, NOTIFY_DELAY_MS)); await notifyStop(clientId, date, kind, stamp); });
  revalidatePath("/", "layout");
  return { ok: true, at: new Date(row.created_at).toISOString() };
}

/** Takes back a Done or Skip. Crew can only undo their own. */
export async function undoStop(clientId: number, date: string, kind: "out" | "in"): Promise<{ ok?: boolean; error?: string }> {
  const me = await currentUser();
  if (!me) return { error: "You're signed out." };
  if (!(await canWorkStop(me, clientId, date, kind))) return { error: "That stop isn't on your route." };
  const sql = await db();
  if (me.role === "owner") await sql`delete from services where client_id=${clientId} and service_date=${date} and kind=${kind}`;
  else await sql`delete from services where client_id=${clientId} and service_date=${date} and kind=${kind} and user_id=${me.id}`;
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Optional photo proof for a finished stop (a small JPEG made in the browser). */
export async function saveStopPhoto(clientId: number, date: string, kind: "out" | "in", dataUrl: string): Promise<{ ok?: boolean; error?: string }> {
  const me = await currentUser();
  if (!me) return { error: "You're signed out." };
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl) || dataUrl.length > 600_000) return { error: "That photo didn't work. Try again." };
  if (!(await canWorkStop(me, clientId, date, kind))) return { error: "That stop isn't on your route." };
  const sql = await db();
  const r = await sql`update services set photo=${dataUrl}, photo_at=now() where client_id=${clientId} and service_date=${date} and kind=${kind}`;
  if (!r.count) return { error: "Mark the stop done first." };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Owner: moves one stop to a crew member for that day (null puts it back on its zone). */
export async function assignStop(clientId: number, date: string, kind: "out" | "in", userId: number | null): Promise<{ ok?: boolean; error?: string }> {
  const me = await currentUser();
  if (me?.role !== "owner") return { error: "Only an owner can move stops." };
  const sql = await db();
  if (userId) await sql`insert into stop_assignments (client_id, service_date, kind, user_id, assigned_by) values (${clientId}, ${date}, ${kind}, ${userId}, ${me.id})
    on conflict (client_id, service_date, kind) do update set user_id = excluded.user_id, assigned_by = excluded.assigned_by, created_at = now()`;
  else await sql`delete from stop_assignments where client_id=${clientId} and service_date=${date} and kind=${kind}`;
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Crew (or an owner) reports a problem at a stop. Lands in the owner Problems inbox. */
export async function reportProblem(clientId: number, kind: string, note: string, photo: string | null, date: string | null): Promise<{ ok?: boolean; error?: string }> {
  const me = await currentUser();
  if (!me) return { error: "You're signed out." };
  if (me.role === "knocker") return { error: "Only the can crew can report stop problems." };
  if (!(PROBLEM_KINDS as readonly string[]).includes(kind)) return { error: "Pick what's wrong." };
  const n = (note || "").trim().slice(0, 500) || null;
  if (kind === "Other" && !n) return { error: "Add a short note about what's wrong." };
  const pic = photo ? photoUrl(photo) : null;
  if (photo && !pic) return { error: "That photo didn't work. Try again." };
  const sql = await db();
  const [c] = await sql`select id from clients where id = ${clientId}`;
  if (!c) return { error: "That customer is gone." };
  const d = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayISO();
  await sql`insert into problem_reports (client_id, user_id, service_date, kind, note, photo) values (${clientId}, ${me.id}, ${d}, ${kind}, ${n}, ${pic})`;
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Holiday week: every pickup that week runs one day late. */
export async function setHolidayShift(f: FormData) {
  const me = await requireOwner();
  const week = String(f.get("week_start") || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return;
  const sql = await db();
  if (f.get("on") === "1") await sql`insert into holiday_shifts (week_start, note, created_by) values (${week}, ${String(f.get("note") || "").slice(0, 100) || null}, ${me.id}) on conflict (week_start) do nothing`;
  else await sql`delete from holiday_shifts where week_start = ${week}`;
  revalidatePath("/", "layout");
}

/**
 * Status page: have someone else cover a whole run. Every stop on that zone's run that isn't done yet moves to
 * them for that one day (userId null hands the run back to the zone's own crew).
 */
export async function coverRun(zoneId: number | null, date: string, kind: "out" | "in", userId: number | null): Promise<{ ok?: boolean; error?: string; moved?: number }> {
  const me = await requireOwner();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (kind !== "out" && kind !== "in")) return { error: "That run is gone." };
  const sql = await db();
  if (userId) {
    const [u] = await sql<{ id: number }[]>`select id from users where id = ${userId} and active and role in ('employee', 'owner')`;
    if (!u) return { error: "That person isn't on the can crew." };
  }
  const { stopsFor } = await import("@/lib/stops");
  const stops = (await stopsFor(date, kind, me)).filter((s) => (s.zone_id ?? null) === zoneId && s.status === "todo");
  if (!stops.length) return { error: "Nothing left to cover on that run." };
  const ids = stops.map((s) => s.id);
  if (userId) await sql`insert into stop_assignments (client_id, service_date, kind, user_id, assigned_by)
    select id, ${date}, ${kind}, ${userId}, ${me.id} from clients where id = any(${ids})
    on conflict (client_id, service_date, kind) do update set user_id = excluded.user_id, assigned_by = excluded.assigned_by, created_at = now()`;
  else await sql`delete from stop_assignments where client_id = any(${ids}) and service_date = ${date} and kind = ${kind}`;
  revalidatePath("/", "layout");
  return { ok: true, moved: ids.length };
}
