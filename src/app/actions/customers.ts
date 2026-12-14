"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { PIN_NEEDED, editUnlocked } from "@/lib/pin";
import { isOwnerSide, requireOwner, requireUser } from "@/lib/auth";
import { geocode, zoneFor } from "@/lib/zones";
import { after } from "next/server";
import { customerById, sendWelcome } from "@/lib/customer";
import { cancelAutopay } from "@/lib/stripe";
import { todayISO } from "@/lib/util";
import { CANS_PHOTO_NEEDED, cansPhoto, houseKey, n, s, sameHouse, signupPrice, stopCard, type FormState, personName } from "./shared";

/* Customers: sign-up by an owner, cancelling, deleting and bringing back, holds and their portal link. */

export async function saveClient(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const sql = await db();
  const id = n(f, "id");
  if (id && me.role !== "owner") return { error: "Only the owner can edit clients." };
  if (id && !(await editUnlocked(me.id))) return { error: PIN_NEEDED };
  const who = personName(f), name = who.name, address = s(f, "address");
  if (!name || !address) return { error: "Name and address are required." };
  // New customers need both names. Customers from before may have only one.
  if (!id && who.split && (!who.first || !who.last)) return { error: "Add their first and last name." };
  if (s(f, "email") && !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(s(f, "email")!)) return { error: "That email doesn't look right. Use a full address like name@email.com, or leave it blank." };
  const photo = cansPhoto(f);
  if (!photo.ok) return { error: photo.error };
  if (!id && !photo.url) return { error: CANS_PHOTO_NEEDED };
  if (!id && !s(f, "phone")) return { error: "Add their phone number. We text them their sign-up link." };
  if (!id) {
    const dupe = await sameHouse(address, n(f, "lat"), n(f, "lng"));
    if (dupe) return { error: dupe };
  }
  let lat = n(f, "lat"), lng = n(f, "lng");
  if (lat == null || lng == null) {
    const g = await geocode(address);
    if (g) { lat = g.lat; lng = g.lng; }
  }
  const [was] = id ? await sql<{ zone_id: number | null }[]>`select zone_id from clients where id=${id}` : [];
  // Once in a zone, a customer stays there until an owner moves them on the Zones page.
  const zone = was?.zone_id ?? (await zoneFor(lat, lng, { day: s(f, "garbage_day"), clientId: id ?? null }));
  const row = {
    name, address, lat, lng,
    garbage_day: s(f, "garbage_day"), recycling_day: s(f, "recycling_day"),
    phone: s(f, "phone"), email: s(f, "email"), payment_method: s(f, "payment_method"), payment_handle: s(f, "payment_handle"),
    // The price is set once, at sign-up. An edit leaves it alone.
    ...(id ? {} : await signupPrice()), cans: n(f, "cans") ?? 1,
    access_notes: s(f, "access_notes"), notes: s(f, "notes"),
    start_date: s(f, "start_date") ?? todayISO(), status: s(f, "status") ?? "active",
    zone_id: zone,
    ...(photo.url ? { cans_photo: photo.url, cans_photo_at: new Date() } : {}),
  };
  let clientId = id;
  if (id) {
    const [old] = await sql<{ status: string; ended_on: string | null }[]>`select status, ended_on::text from clients where id=${id}`;
    const endedOn = row.status === "cancelled" ? (old?.status === "cancelled" && old.ended_on ? old.ended_on : todayISO()) : null;
    Object.assign(row, { ended_on: endedOn });
    await sql`update clients set ${sql(row)} where id=${id}`;
  } else {
    const leadId = n(f, "lead_id");
    // The customer and their door record are saved together or not at all, one sign-up per house at a time.
    const made = await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext(${houseKey(address)}))`;
      const dupe = await sameHouse(address, lat, lng, tx as never);
      if (dupe) return { dupe };
      const [lk] = leadId ? await tx<{ knocked_by: number | null }[]>`select knocked_by from leads where id=${leadId}` : [];
      const [c] = await tx<{ id: number }[]>`insert into clients ${tx({ ...row, lead_id: leadId, signed_by: lk?.knocked_by ?? me.id })} returning id`;
      if (leadId) await tx`update leads set client_id=${c.id}, status='client' where id=${leadId}`;
      else
        await tx`insert into leads (address, lat, lng, name, phone, email, status, knocked_by, client_id)
          values (${address}, ${lat}, ${lng}, ${name}, ${row.phone}, ${row.email}, 'client', ${me.id}, ${c.id})`;
      return { id: c.id };
    });
    if ("dupe" in made) return { error: made.dupe };
    clientId = made.id;
  }
  // New customer: one email and one text with the link that opens their account. Never holds up the sign-up.
  if (!id && clientId) { const newId = clientId; after(async () => { try { await sendWelcome(newId); } catch (e) { console.error("Welcome message failed:", e); } }); }
  if (id && row.status === "cancelled") await stopCard(id);
  revalidatePath("/", "layout");
  // A door knocker's own sign-up goes to the page that waits for the customer to pay.
  if (!id && me.role === "knocker") redirect(`/clients/${clientId}/waiting${lat == null ? "?nogeo=1" : ""}`);
  if (!id && s(f, "return_to") === "/customers") redirect(`/customers?added=${clientId}`);
  redirect(`${(await isOwnerSide()) ? "/owner/customers" : "/clients"}/${clientId}${lat == null ? "?nogeo=1" : ""}`);
}

/** Owner: turn one customer's autopay off without cancelling their service. Needs the owner PIN. */
export async function ownerStopAutopay(clientId: number): Promise<{ ok?: boolean; error?: string }> {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return { error: PIN_NEEDED };
  const c = await customerById(clientId);
  if (!c) return { error: "That customer is gone." };
  try {
    await cancelAutopay(c);
  } catch (e) {
    console.error("Owner could not turn autopay off for customer", clientId, e);
    return { error: "Stripe wouldn't turn autopay off. Try again in a minute, or cancel the subscription in Stripe." };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteClient(f: FormData) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const sql = await db();
  const id = n(f, "id");
  // Never delete someone whose card would keep being charged: the customer stays until autopay is really off.
  if (id && !(await stopCard(id))) redirect(`${(await isOwnerSide()) ? "/owner/customers" : "/clients"}/${id}?autopay_stuck=1`);
  // Delete hides the customer and ends their service. Their details stay until an owner erases them for good.
  await sql`update clients set deleted_at = now(), deleted_was = status, status = 'cancelled', ended_on = coalesce(ended_on, ${todayISO()}) where id = ${id} and deleted_at is null`;
  await sql`delete from route_positions where client_id = ${id}`;
  // Their door pin stops counting as a sign-up (leaderboard, results, pay): it goes back to "Interested".
  await sql`update leads set status = 'interested' where client_id = ${id} and status = 'client'`;
  revalidatePath("/", "layout");
  redirect((await isOwnerSide()) ? "/owner/customers" : "/clients");
}

/** Brings a deleted customer back the way they were (active again if they were active). Needs the owner PIN. */
export async function restoreClient(f: FormData) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const sql = await db();
  const id = n(f, "id") ?? 0;
  const [c] = await sql<{ address: string; lat: number | null; lng: number | null; was: string | null }[]>`select address, lat, lng, deleted_was as was from clients where id = ${id} and deleted_at is not null`;
  if (!c) return;
  // If the same house was signed up again while this one was deleted, they come back cancelled, never as a second active customer.
  const twin = (c.was ?? "cancelled") !== "cancelled" && (await sameHouse(c.address, c.lat, c.lng));
  const back = twin ? "cancelled" : c.was ?? "cancelled";
  await sql`update clients set status = ${back}, ended_on = case when ${back} = 'cancelled' then ended_on end, deleted_at = null, deleted_was = null where id = ${id}`;
  await sql`update leads set status = 'client' where client_id = ${id} and status = 'interested'`;
  if (twin) { revalidatePath("/", "layout"); redirect(`${(await isOwnerSide()) ? "/owner/customers" : "/clients"}/${id}?twin=1`); }
  revalidatePath("/", "layout");
}

/** Wipes a deleted customer and everything about them. Cannot be undone. Only for a customer already deleted. Needs the owner PIN. */
export async function eraseClient(f: FormData) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const sql = await db();
  const id = n(f, "id");
  if (id && !(await stopCard(id))) redirect(`${(await isOwnerSide()) ? "/owner/customers" : "/clients"}/${id}?autopay_stuck=1`);
  await sql`delete from clients where id = ${id} and deleted_at is not null`;
  revalidatePath("/", "layout");
  redirect((await isOwnerSide()) ? "/owner/customers?status=deleted" : "/clients");
}

/** Find a customer's house on the map again from their address (for houses saved without a location). */
export async function locateClient(clientId: number): Promise<{ ok?: boolean; error?: string }> {
  await requireOwner();
  const sql = await db();
  const [c] = await sql<{ address: string; garbage_day: string | null }[]>`select address, garbage_day from clients where id = ${clientId}`;
  if (!c) return { error: "That customer is gone." };
  const at = await geocode(c.address);
  if (!at) return { error: "Couldn't find that address. Open the customer and fix it." };
  const z = await zoneFor(at.lat, at.lng, { day: c.garbage_day, clientId });
  await sql`update clients set lat = ${at.lat}, lng = ${at.lng}, zone_id = coalesce(zone_id, ${z}) where id = ${clientId}`;
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Owner: add or replace the photo of where a customer's cans are kept. */
export async function saveCansPhoto(clientId: number, dataUrl: string): Promise<{ ok?: boolean; error?: string }> {
  await requireOwner();
  const f = new FormData();
  f.set("cans_photo", dataUrl);
  const p = cansPhoto(f);
  if (!p.ok || !p.url) return { error: p.ok ? "Pick a photo." : p.error };
  const sql = await db();
  await sql`update clients set cans_photo=${p.url}, cans_photo_at=now() where id=${clientId}`;
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setSignedBy(f: FormData) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const sql = await db();
  await sql`update clients set signed_by=${n(f, "signed_by")} where id=${n(f, "id")}`;
  revalidatePath("/", "layout");
}

export async function resolveProblem(f: FormData) {
  const me = await requireOwner();
  const id = Number(f.get("id"));
  const reopen = f.get("reopen") === "1";
  const note = String(f.get("resolution") || "").trim().slice(0, 500) || null;
  const sql = await db();
  if (reopen) await sql`update problem_reports set status = 'open', resolved_by = null, resolved_at = null where id = ${id}`;
  else await sql`update problem_reports set status = 'resolved', resolution = ${note}, resolved_by = ${me.id}, resolved_at = now() where id = ${id}`;
  revalidatePath("/", "layout");
}

/** Vacation hold: the house drops off crew runs for these dates. */
export async function addHold(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireOwner();
  const clientId = Number(f.get("client_id"));
  const from = String(f.get("start_date") || ""), to = String(f.get("end_date") || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return { error: "Pick both dates." };
  if (to < from) return { error: "The end date is before the start date." };
  const note = String(f.get("note") || "").trim().slice(0, 200) || null;
  const sql = await db();
  await sql`insert into customer_holds (client_id, start_date, end_date, note, created_by) values (${clientId}, ${from}, ${to}, ${note}, ${me.id})`;
  revalidatePath("/", "layout");
  return { ok: "Hold added." };
}

export async function removeHold(f: FormData) {
  await requireOwner();
  const sql = await db();
  await sql`delete from customer_holds where id = ${Number(f.get("id"))}`;
  revalidatePath("/", "layout");
}

export async function cancelClient(f: FormData) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const id = Number(f.get("id"));
  const sql = await db();
  if (f.get("undo") === "1") await sql`update clients set status = 'active', ended_on = null where id = ${id}`;
  else {
    await sql`update clients set status = 'cancelled', ended_on = ${todayISO()} where id = ${id}`;
    await stopCard(id);
  }
  revalidatePath("/", "layout");
}

// ───────────────────────── Zones: cap, span, pickup day ─────────────────────────

const RESEND_LIMIT = 3, RESEND_GAP_SECONDS = 60;

/**
 * The waiting-for-payment page: the person who signed the customer up sends the sign-up link again (same email
 * and text as the first one). At most 3 times per customer, a minute apart, and never once they have paid.
 */
export async function resendSignupLink(clientId: number): Promise<{ ok?: string; error?: string }> {
  const me = await requireUser();
  const sql = await db();
  const [c] = await sql<{ signed_by: number | null; status: string; paid: boolean; resends: number; fresh: boolean }[]>`
    select signed_by, status, exists (select 1 from payments p where p.client_id = c.id) as paid, welcome_resends as resends,
      coalesce(welcome_sent_at > now() - make_interval(secs => ${RESEND_GAP_SECONDS}), false) as fresh
    from clients c where id = ${clientId} and deleted_at is null`;
  if (!c || (me.role !== "owner" && c.signed_by !== me.id)) return { error: "That isn't your customer." };
  if (c.status === "cancelled") return { error: "This customer is cancelled." };
  if (c.paid) return { error: "They already paid." };
  if (c.fresh) return { error: "A link just went out. Give it a minute before sending another." };
  if (c.resends >= RESEND_LIMIT) return { error: "The link has been sent again 3 times already. Ask an owner to help." };
  const r = await sendWelcome(clientId);
  if (!r || (!r.email && !r.sms)) return { error: "The link didn't send. Check their phone number and email with an owner." };
  await sql`update clients set welcome_resends = welcome_resends + 1 where id = ${clientId}`;
  revalidatePath("/", "layout");
  return { ok: `Sent again by ${[r.sms ? "text" : null, r.email ? "email" : null].filter(Boolean).join(" and ")}.` };
}

/** Owner: sends a customer their account link again (email and text), and hands the link back to copy. */
export async function sendPortalLink(clientId: number): Promise<{ email?: boolean; sms?: boolean; link?: string; error?: string }> {
  const me = await requireOwner();
  // Sending a text or email from the owner side needs the owner PIN (Thomas, 2026-12-14).
  if (!(await editUnlocked(me.id))) return { error: PIN_NEEDED };
  const r = await sendWelcome(clientId);
  if (!r) return { error: "That customer is gone." };
  revalidatePath("/", "layout");
  return r;
}
