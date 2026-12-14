"use server";

import { MIN_CORNERS, polyInside } from "@/lib/geo";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireKnocking, requireOwner, requireUser } from "@/lib/auth";
import { knockBoundary, geocode, zoneFor, pinsInPolygon } from "@/lib/zones";
import { after } from "next/server";
import { sendWelcome } from "@/lib/customer";
import { TZ, addDays, todayISO } from "@/lib/util";
import { CANS_PHOTO_NEEDED, cansPhoto, houseKey, n, s, sameHouse, signupPrice, type FormState, personName } from "./shared";

/* Door knocking: leads, pins and knocking areas. */

/** Most pins a door knocker can delete in one business day. Owners have no limit. */
const PIN_DELETE_LIMIT = 15;

export async function saveLead(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const sql = await db();
  const status = s(f, "status"), who = personName(f);
  if (s(f, "email") && !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(s(f, "email")!)) return { error: "That email doesn't look right. Use a full address like name@email.com, or leave it blank." };
  let address = s(f, "address");
  // Map pins are saved by coordinates only; just a new client needs a real address.
  const pinLat = n(f, "lat"), pinLng = n(f, "lng");
  if (!address && status !== "client" && pinLat != null && pinLng != null) address = `Pin at ${pinLat.toFixed(5)}, ${pinLng.toFixed(5)}`;
  if (!address) return { error: status === "client" ? "Type their address to sign them up." : "Tap the house on the map first." };
  if (!status) return { error: "Pick what happened at the door." };
  if (status === "client" && f.has("garbage_day")) {
    if (!who.name) return { error: "Add their name to sign them up." };
    if (who.split && (!who.first || !who.last)) return { error: "Add their first and last name to sign them up." };
    if (!s(f, "garbage_day")) return { error: "Pick their garbage day." };
    if (!s(f, "phone")) return { error: "Add their phone number. We text them their sign-up link." };
    const dupe = await sameHouse(address, n(f, "lat"), n(f, "lng"));
    if (dupe) return { error: dupe };
    const p = cansPhoto(f);
    if (!p.ok) return { error: p.error };
    if (!p.url) return { error: CANS_PHOTO_NEEDED };
  }
  let lat = n(f, "lat"), lng = n(f, "lng");
  if (lat == null || lng == null) {
    const g = await geocode(address);
    if (g) { lat = g.lat; lng = g.lng; }
  }
  const id = n(f, "id");
  if (id && me.role !== "owner") {
    const [cur] = await sql<{ client_id: number | null }[]>`select client_id from leads where id=${id}`;
    if (cur?.client_id) return { error: "This house is a customer now. Only an owner can change it." };
  }
  const signup = status === "client" && !!s(f, "garbage_day");
  const price = signup ? await signupPrice() : null;
  const zoneId = signup ? await zoneFor(lat, lng, { day: s(f, "garbage_day") }) : null;
  const photo = signup ? cansPhoto(f) : null;
  // The door record and the new customer are saved together or not at all. The lock makes two people
  // signing the same house at the same moment take turns, so the second one is told it's already a customer.
  const saved = await sql.begin(async (tx) => {
    if (signup) {
      await tx`select pg_advisory_xact_lock(hashtext(${houseKey(address!)}))`;
      const dupe = await sameHouse(address!, lat, lng, tx as never);
      if (dupe) return { dupe };
    }
    let leadId: number;
    if (id) {
      await tx`update leads set address=${address}, lat=${lat}, lng=${lng}, name=${who.name}, phone=${s(f, "phone")}, email=${s(f, "email")},
        status=${status}, follow_up_date=${status === "come_back" ? s(f, "follow_up_date") : null}, notes=${s(f, "notes")},
        owner_id=${status === "come_back" ? (me.role === "owner" ? tx`coalesce(owner_id, ${me.id})` : me.id) : null} where id=${id}`;
      leadId = id;
    } else {
      const [l] = await tx<{ id: number }[]>`insert into leads (address, lat, lng, name, phone, email, status, follow_up_date, notes, knocked_by, owner_id)
        values (${address}, ${lat}, ${lng}, ${who.name}, ${s(f, "phone")}, ${s(f, "email")}, ${status},
        ${status === "come_back" ? s(f, "follow_up_date") : null}, ${s(f, "notes")}, ${me.id}, ${status === "come_back" ? me.id : null}) returning id`;
      leadId = l.id;
    }
    const [l] = await tx<{ client_id: number | null }[]>`select client_id from leads where id=${leadId}`;
    let newClient: number | null = null;
    if (signup && !l.client_id) {
      // Full signup was filled in on the knock form: create the customer now.
      const row = {
        name: who.name ?? address, address, lat, lng,
        garbage_day: s(f, "garbage_day"), recycling_day: s(f, "recycling_day"),
        phone: s(f, "phone"), email: s(f, "email"), payment_method: s(f, "payment_method"), payment_handle: s(f, "payment_handle"),
        ...price!, cans: n(f, "cans") ?? 1,
        access_notes: s(f, "access_notes"), notes: s(f, "notes"),
        start_date: s(f, "start_date") ?? todayISO(), status: "active",
        zone_id: zoneId, lead_id: leadId, signed_by: me.id,
        ...(photo?.ok && photo.url ? { cans_photo: photo.url, cans_photo_at: new Date() } : {}),
      };
      const [c] = await tx<{ id: number }[]>`insert into clients ${tx(row)} returning id`;
      await tx`update leads set client_id=${c.id} where id=${leadId}`;
      newClient = c.id;
    }
    return { leadId, newClient, hasClient: !!l.client_id || newClient != null };
  });
  if ("dupe" in saved) return { error: saved.dupe };
  const leadId = saved.leadId;
  revalidatePath("/", "layout");
  if (status === "client") {
    if (saved.newClient) {
      // Same welcome email + text as the full sign-up form sends.
      const newId = saved.newClient;
      after(async () => { try { await sendWelcome(newId); } catch (e) { console.error("Welcome message failed:", e); } });
      redirect(`/clients/${newId}/waiting${lat == null ? "?nogeo=1" : ""}`);
    }
    if (!saved.hasClient) redirect(`/clients/new?lead=${leadId}`);
  }
  if (id) redirect(me.role === "knocker" ? "/knock" : "/leads");
  return { ok: "Saved! On to the next door.", leadId };
}

export async function deleteLead(f: FormData) {
  await requireOwner();
  const sql = await db();
  await sql`delete from leads where id=${n(f, "id")}`;
  revalidatePath("/", "layout");
  redirect("/leads");
}

/** Takes back a knock the person just logged (mis-tap). Only their own, only within 5 minutes, never a signed-up client. */
/** Changes a placed pin's status from its map preview (not to Customer: that goes through signup). */
export async function changeKnockStatus(id: number, status: string): Promise<{ ok?: boolean; error?: string; prev?: string }> {
  const me = await requireKnocking();
  if (!["not_interested", "come_back", "interested", "not_home", "no_knock"].includes(status)) return { error: "Pick a status." };
  const sql = await db();
  const [l] = await sql<{ status: string; knocked_by: number | null; owner_id: number | null; client_id: number | null }[]>`select status, knocked_by, owner_id, client_id from leads where id=${id}`;
  if (!l) return { error: "That knock is gone." };
  if (l.client_id) return { error: "This house is a customer now. Only an owner can change it." };
  if (me.role !== "owner" && l.knocked_by !== me.id && l.owner_id !== me.id) return { error: "Only the person who knocked this door can change it." };
  if (status === "come_back") {
    await sql`update leads set status='come_back', follow_up_date=coalesce(follow_up_date, ${addDays(todayISO(), 3)}::date), owner_id=coalesce(owner_id, ${me.id}) where id=${id}`;
  } else {
    await sql`update leads set status=${status}, follow_up_date=null, owner_id=null where id=${id}`;
  }
  revalidatePath("/", "layout");
  return { ok: true, prev: l.status };
}

/** Adds or changes the note on a knock from its map pin. */
export async function saveKnockNote(id: number, notes: string): Promise<{ ok?: boolean; error?: string }> {
  const me = await requireKnocking();
  const sql = await db();
  const [l] = await sql<{ knocked_by: number | null; owner_id: number | null; client_id: number | null }[]>`select knocked_by, owner_id, client_id from leads where id=${id}`;
  if (!l) return { error: "That knock is gone." };
  if (me.role !== "owner") {
    if (l.client_id) return { error: "This house is a customer now. Only an owner can change it." };
    if (l.knocked_by !== me.id && l.owner_id !== me.id) return { error: "Only the person who knocked this door can change its note." };
  }
  const text = notes.trim() || null;
  await sql`update leads set notes=${text} where id=${id}`;
  // No revalidate here: it would redraw the map and close the pin's preview mid-edit.
  return { ok: true };
}

export async function undoKnock(id: number) {
  const me = await requireUser();
  const sql = await db();
  if (me.role !== "owner") {
    const [{ used }] = await sql<{ used: number }[]>`select count(*)::int as used from pin_deletions
      where user_id=${me.id} and (deleted_at at time zone ${TZ})::date = ${todayISO()}::date`;
    if (used >= PIN_DELETE_LIMIT) return { error: `Daily limit of ${PIN_DELETE_LIMIT} deleted pins reached. Change the pin's status instead.` };
  }
  const r = await sql`delete from leads where id=${id} and knocked_by=${me.id} and client_id is null and created_at > now() - interval '5 minutes' returning id`;
  if (!r.length) return { error: "Too late to undo. Open the knock to change it." };
  await sql`insert into pin_deletions (user_id, lead_id) values (${me.id}, ${id})`;
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setKnockGoal(f: FormData) {
  const me = await requireKnocking();
  const sql = await db();
  const goal = Math.max(1, Math.min(500, Math.round(n(f, "goal") ?? 30)));
  await sql`update users set knock_goal=${goal} where id=${me.id}`;
  revalidatePath("/", "layout");
}

/**
 * A knocking area with pins in it is locked: changing or deleting it needs the owner's own password again.
 * Returns an error to show, or null when the change may go ahead.
 */
async function lockedTurfCheck(ownerId: number, turfId: number | undefined, password: string | undefined): Promise<string | null> {
  if (!turfId) return null;
  const sql = await db();
  const [t] = await sql<{ polygon: [number, number][] }[]>`select polygon from turfs where id = ${turfId}`;
  if (!t) return null;
  const pins = await pinsInPolygon(t.polygon);
  if (!pins) return null;
  if (!password) return `locked:${pins}`;
  const [me] = await sql<{ password_hash: string }[]>`select password_hash from users where id = ${ownerId}`;
  if (!me || !(await bcrypt.compare(password, me.password_hash))) return "Wrong password. The area wasn't changed.";
  return null;
}

export async function saveTurf(payload: { id?: number; name: string; color: string; flat_rate: number; polygon: [number, number][]; employees: number[]; password?: string }) {
  const me = await requireOwner();
  const lock = await lockedTurfCheck(me.id, payload.id, payload.password);
  if (lock) return { error: lock };
  const sql = await db();
  if (!payload.name?.trim()) return { error: "Give the turf a name." };
  if (!Array.isArray(payload.polygon) || payload.polygon.length < MIN_CORNERS) return { error: `A knocking area needs at least ${MIN_CORNERS} corners.` };
  const boundary = await knockBoundary();
  if (!boundary) return { error: "Draw the general boundary first." };
  if (!polyInside(payload.polygon, boundary)) return { error: "That area goes outside the general boundary. Keep every corner and side inside the thick line." };
  const row = { name: payload.name.trim(), color: payload.color || "#2563eb", polygon: sql.json(payload.polygon) };
  let id = payload.id;
  if (id) await sql`update turfs set ${sql(row)} where id=${id}`;
  else [{ id }] = await sql<{ id: number }[]>`insert into turfs ${sql(row)} returning id`;
  await sql`delete from knocker_turfs where turf_id=${id!}`;
  for (const uid of payload.employees || []) await sql`insert into knocker_turfs (user_id, turf_id) values (${uid}, ${id!})`;
  revalidatePath("/", "layout");
  return { ok: true, id };
}

export async function deleteTurf(id: number, password?: string) {
  const me = await requireOwner();
  const lock = await lockedTurfCheck(me.id, id, password);
  if (lock) return { error: lock };
  const sql = await db();
  await sql`delete from turfs where id=${id}`;
  revalidatePath("/", "layout");
  return { ok: true };
}

// ───────────────────────── Owner portal ─────────────────────────

/** Door knocking: who knocks this area (turf). They see it outlined on their Knock map. */
export async function setTurfKnockers(turfId: number, userIds: number[]): Promise<{ ok?: boolean }> {
  await requireOwner();
  const sql = await db();
  await sql`delete from knocker_turfs where turf_id = ${turfId}`;
  for (const u of userIds.map(Number).filter(Boolean)) await sql`insert into knocker_turfs (user_id, turf_id) values (${u}, ${turfId}) on conflict do nothing`;
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Delete a pin from the map. Door knockers: only pins they placed, within 24 hours, not customers,
 * at most PIN_DELETE_LIMIT a day. Owners (also when working as a knocker): any pin, no limit.
 */
export async function deletePin(id: number): Promise<{ ok?: boolean; error?: string }> {
  const me = await requireKnocking();
  const sql = await db();
  const [l] = await sql<{ knocked_by: number | null; client_id: number | null; fresh: boolean }[]>`
    select knocked_by, client_id, created_at > now() - interval '24 hours' as fresh from leads where id = ${id}`;
  if (!l) return { error: "That pin is already gone." };
  if (me.role !== "owner") {
    if (l.knocked_by !== me.id) return { error: "You can only delete pins you placed." };
    if (l.client_id) return { error: "This house is a customer. Only an owner can remove it." };
    if (!l.fresh) return { error: "Pins can be deleted for 24 hours after placing. Change the status instead." };
    const [{ used }] = await sql<{ used: number }[]>`select count(*)::int as used from pin_deletions
      where user_id = ${me.id} and (deleted_at at time zone ${TZ})::date = ${todayISO()}::date`;
    if (used >= PIN_DELETE_LIMIT) return { error: `Daily limit of ${PIN_DELETE_LIMIT} deleted pins reached. Change the pin's status instead.` };
  }
  await sql`delete from leads where id = ${id}`;
  if (me.role !== "owner") await sql`insert into pin_deletions (user_id, lead_id) values (${me.id}, ${id})`;
  revalidatePath("/", "layout");
  return { ok: true };
}
