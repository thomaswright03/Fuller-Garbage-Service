"use server";

import { MIN_CORNERS, polyInside } from "@/lib/geo";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { asPayday, periodPay, shortDay } from "@/lib/payouts";
import { PIN_NEEDED, editUnlocked, ownerControlsOpen, unlockWithPin } from "@/lib/pin";
import { currentUser, endSession, isOwnerSide, portalPaths, requireKnocking, requireOwner, requireUser, startSession } from "@/lib/auth";
import { canMoveInto, knockBoundary, geocode, reassignAllClients, spanMiles, zoneFor, zoneRules, pinsInPolygon } from "@/lib/zones";
import { after } from "next/server";
import { customerById, notifyStop, sendWelcome, sendMissedNotices } from "@/lib/customer";
import { cancelAutopay, pauseAllAutopay } from "@/lib/stripe";
import { purgeOldPhotos } from "@/lib/photos";
import { binRow, eraseBinItem, restoreBinItem } from "@/lib/bin";
import { recordFailure, resolveFailure } from "@/lib/failures";
import { SWITCHES, setSwitch, type Switch } from "@/lib/switches";
import { MONTHLY_PRICE, PROBLEM_KINDS, SKIP_PHOTO_REASONS, polygonsOverlap, TZ, addDays, money, todayISO } from "@/lib/util";

/** How long a customer update waits after the crew's tap, so an Undo sends nothing. */
const NOTIFY_DELAY_MS = 20_000;

/** Most pins a door knocker can delete in one business day. Owners have no limit. */
const PIN_DELETE_LIMIT = 15;

const s = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
};
const n = (f: FormData, k: string) => {
  const v = s(f, k);
  if (v == null) return null;
  const x = Number(v.replace(/[$,]/g, ""));
  return Number.isFinite(x) ? x : null;
};

export type FormState = { error?: string; ok?: string; leadId?: number } | undefined;

/* ---------- auth ---------- */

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
  if (nick.length > 20) return { error: "Keep the nickname to 20 characters or fewer." };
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

/* ---------- leads ---------- */

export async function saveLead(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const sql = await db();
  const status = s(f, "status");
  if (s(f, "email") && !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(s(f, "email")!)) return { error: "That email doesn't look right. Use a full address like name@email.com, or leave it blank." };
  let address = s(f, "address");
  // Map pins are saved by coordinates only; just a new client needs a real address.
  const pinLat = n(f, "lat"), pinLng = n(f, "lng");
  if (!address && status !== "client" && pinLat != null && pinLng != null) address = `Pin at ${pinLat.toFixed(5)}, ${pinLng.toFixed(5)}`;
  if (!address) return { error: status === "client" ? "Type their address to sign them up." : "Tap the house on the map first." };
  if (!status) return { error: "Pick what happened at the door." };
  if (status === "client" && f.has("garbage_day")) {
    if (!s(f, "name")) return { error: "Add their name to sign them up." };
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
      await tx`update leads set address=${address}, lat=${lat}, lng=${lng}, name=${s(f, "name")}, phone=${s(f, "phone")}, email=${s(f, "email")},
        status=${status}, follow_up_date=${status === "come_back" ? s(f, "follow_up_date") : null}, notes=${s(f, "notes")},
        owner_id=${status === "come_back" ? (me.role === "owner" ? tx`coalesce(owner_id, ${me.id})` : me.id) : null} where id=${id}`;
      leadId = id;
    } else {
      const [l] = await tx<{ id: number }[]>`insert into leads (address, lat, lng, name, phone, email, status, follow_up_date, notes, knocked_by, owner_id)
        values (${address}, ${lat}, ${lng}, ${s(f, "name")}, ${s(f, "phone")}, ${s(f, "email")}, ${status},
        ${status === "come_back" ? s(f, "follow_up_date") : null}, ${s(f, "notes")}, ${me.id}, ${status === "come_back" ? me.id : null}) returning id`;
      leadId = l.id;
    }
    const [l] = await tx<{ client_id: number | null }[]>`select client_id from leads where id=${leadId}`;
    let newClient: number | null = null;
    if (signup && !l.client_id) {
      // Full signup was filled in on the knock form: create the customer now.
      const row = {
        name: s(f, "name") ?? address, address, lat, lng,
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
      redirect(`/clients/${newId}?welcome=1${lat == null ? "&nogeo=1" : ""}`);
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

/* ---------- clients ---------- */

/**
 * The price a new customer is signed up at: the one in owner Settings at that moment ($30 if none is saved).
 * It is written once, at sign-up. Editing a customer never changes their price; weekly_price is kept in step for older code.
 */
async function signupPrice() {
  const sql = await db();
  const [r] = await sql<{ value: string }[]>`select value from settings where key = 'monthly_price'`;
  const p = r && Number(r.value) > 0 ? Number(r.value) : MONTHLY_PRICE;
  return { monthly_price: p, weekly_price: Math.round((p * 12 / 52) * 100) / 100 };
}

/** One key per house for the sign-up lock: the street line with spacing, punctuation and case removed. */
const houseKey = (address: string) => "house:" + address.split(",")[0].replace(/[^a-zA-Z0-9]/g, "").toLowerCase();

/**
 * Is this house already a customer? Matches the same address (ignoring spacing, punctuation and case), or a pin
 * within a few yards with the same house number. Returns the message to show, or null.
 */
async function sameHouse(address: string, lat: number | null, lng: number | null, within?: Awaited<ReturnType<typeof db>>): Promise<string | null> {
  const sql = within ?? (await db());
  const num = address.trim().match(/^\d+/)?.[0] ?? "";
  const [c] = await sql<{ name: string; signer: string | null }[]>`
    select c.name, u.name as signer from clients c left join users u on u.id = c.signed_by
    where c.status <> 'cancelled' and (
      lower(regexp_replace(split_part(c.address, ',', 1), '[^a-zA-Z0-9]', '', 'g')) = lower(regexp_replace(split_part(${address}, ',', 1), '[^a-zA-Z0-9]', '', 'g'))
      or (${lat}::float8 is not null and c.lat is not null and abs(c.lat - ${lat}::float8) < 0.00008 and abs(c.lng - ${lng}::float8) < 0.00008
        and (${num} = '' or substring(c.address from '^\\s*(\\d+)') is null or substring(c.address from '^\\s*(\\d+)') = ${num})))
    limit 1`;
  return c ? `This house is already a customer (${c.name}${c.signer ? `, signed by ${c.signer}` : ""}). It can't be signed up twice.` : null;
}

/** Photo of where the cans are kept: a small JPEG made in the browser. Returns null when none was sent. */
function cansPhoto(f: FormData): { ok: true; url: string | null } | { ok: false; error: string } {
  const url = s(f, "cans_photo");
  if (!url) return { ok: true, url: null };
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url) || url.length > 700_000) return { ok: false, error: "That can photo didn't work. Take it again." };
  return { ok: true, url };
}
/** A photo data URL from the browser, or null if missing/invalid. */
function photoUrl(url: string | null | undefined): string | null {
  return url && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url) && url.length <= 700_000 ? url : null;
}
const CANS_PHOTO_NEEDED = "Take a picture of where the cans are kept before signing them up.";

export async function saveClient(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const sql = await db();
  const id = n(f, "id");
  if (id && me.role !== "owner") return { error: "Only the owner can edit clients." };
  if (id && !(await editUnlocked(me.id))) return { error: PIN_NEEDED };
  const name = s(f, "name"), address = s(f, "address");
  if (!name || !address) return { error: "Name and address are required." };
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
  if (!id && s(f, "return_to") === "/customers") redirect(`/customers?added=${clientId}`);
  redirect(`${(await isOwnerSide()) ? "/owner/customers" : "/clients"}/${clientId}${lat == null ? "?nogeo=1" : ""}`);
}

/** A customer who leaves must not keep being charged: turns their card autopay off. False if Stripe would not do it. */
async function stopCard(clientId: number): Promise<boolean> {
  try {
    const c = await customerById(clientId);
    if (c?.stripe_subscription_id) await cancelAutopay(c);
    return true;
  } catch (e) {
    console.error("Could not turn autopay off for customer", clientId, e);
    await recordFailure({ kind: "autopay", clientId, what: "A customer left but their autopay could not be turned off. Cancel their subscription in Stripe so they are not charged again.", error: e });
    return false;
  }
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

/** Deleted list in Settings: put a payment, payout or cost back. Needs the owner PIN. */
export async function restoreDeleted(f: FormData): Promise<void> {
  const me = await requireOwner();
  if (!(await ownerControlsOpen(me.id))) return;
  const r = await restoreBinItem(n(f, "id") ?? 0);
  revalidatePath("/", "layout");
  if (r.error) redirect("/owner/settings?bin=stuck#deleted");
}

/** Deleted list in Settings: erase one for good. Needs the owner PIN. */
export async function eraseDeleted(f: FormData): Promise<void> {
  const me = await requireOwner();
  if (!(await ownerControlsOpen(me.id))) return;
  await eraseBinItem(n(f, "id") ?? 0);
  revalidatePath("/", "layout");
}

export async function recordPayment(f: FormData) {
  await requireOwner();
  const sql = await db();
  const amount = n(f, "amount");
  if (!amount) return;
  const on = s(f, "paid_on") ?? todayISO();
  // Which month's bill this pays. Left out, it's the month it was paid in.
  const month = /^\d{4}-\d{2}$/.test(s(f, "for_month") ?? "") ? s(f, "for_month")! : on.slice(0, 7);
  // A double tap on the button must not record the same payment twice.
  const [again] = await sql`select 1 from payments where client_id = ${n(f, "client_id")} and amount = ${amount} and for_month = ${month} and stripe_ref is null and created_at > now() - interval '15 seconds'`;
  if (again) return;
  await sql`insert into payments (client_id, amount, paid_on, method, note, for_month) values (${n(f, "client_id")}, ${amount}, ${on}, ${s(f, "method")}, ${s(f, "note")}, ${month})`;
  revalidatePath("/", "layout");
}

export async function deletePayment(f: FormData) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const sql = await db();
  const id = n(f, "id") ?? 0;
  const [p] = await sql<{ amount: number; paid_on: string; name: string | null }[]>`select p.amount, p.paid_on::text, c.name from payments p left join clients c on c.id = p.client_id where p.id = ${id}`;
  if (p) await binRow("payments", id, `${money(p.amount)} from ${p.name ?? "a customer"}, ${p.paid_on}`, me.name);
  revalidatePath("/", "layout");
}

/* ---------- team ---------- */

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

export async function addPayout(f: FormData) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const sql = await db();
  const amount = n(f, "amount");
  if (!amount) return;
  const kind = s(f, "kind") === "royalty" ? "royalty" : "pay";
  await sql`insert into payouts (user_id, amount, paid_on, note, kind) values (${n(f, "user_id")}, ${amount}, ${s(f, "paid_on") ?? todayISO()}, ${s(f, "note")}, ${kind})`;
  revalidatePath("/", "layout");
}

export async function clock(f: FormData) {
  const me = await requireUser();
  const sql = await db();
  const [open] = await sql<{ id: number }[]>`select id from time_entries where user_id=${me.id} and end_at is null order by start_at desc limit 1`;
  if (f.get("dir") === "in" && !open) await sql`insert into time_entries (user_id) values (${me.id})`;
  if (f.get("dir") === "out" && open) await sql`update time_entries set end_at=now() where id=${open.id}`;
  revalidatePath("/", "layout");
}

/* ---------- zones ---------- */

export async function saveZone(payload: { id?: number; name: string; color: string; flat_rate: number; polygon: [number, number][]; employees: number[] }) {
  await requireOwner();
  const sql = await db();
  if (!payload.name?.trim()) return { error: "Give the zone a name." };
  if (!Array.isArray(payload.polygon) || payload.polygon.length < 3) return { error: "A zone needs at least 3 corners." };
  const row = { name: payload.name.trim(), color: payload.color || "#16a34a", flat_rate: Number(payload.flat_rate) || 0, polygon: sql.json(payload.polygon) };
  let id = payload.id;
  if (id) await sql`update zones set ${sql(row)} where id=${id}`;
  else [{ id }] = await sql<{ id: number }[]>`insert into zones ${sql(row)} returning id`;
  const keep = await sql<{ user_id: number; flat_rate: number | null }[]>`select user_id, flat_rate from employee_zones where zone_id=${id!}`;
  await sql`delete from employee_zones where zone_id=${id!}`;
  for (const uid of payload.employees || []) {
    await sql`insert into employee_zones (user_id, zone_id, flat_rate) values (${uid}, ${id!}, ${keep.find((k) => k.user_id === uid)?.flat_rate ?? null})`;
  }
  // A house belongs to one zone for good: only customers with no zone get placed. Nobody is moved.
  await reassignAllClients();
  const others = await sql<{ name: string; polygon: [number, number][] }[]>`select name, polygon from zones where id <> ${id!}`;
  const hits = others.filter((o) => polygonsOverlap(payload.polygon, o.polygon || [])).map((o) => o.name);
  revalidatePath("/", "layout");
  return { ok: true, id, warning: hits.length ? `Saved, but this zone overlaps ${hits.join(", ")}. Zones shouldn't overlap. Redraw the edge so each house sits in one zone.` : undefined };
}

/** Rename or recolor a zone from the Zones pages. Houses, crew and the pickup day stay as they are. */
export async function updateZone(id: number, name: string, color: string): Promise<{ ok?: boolean; error?: string }> {
  await requireOwner();
  const nm = (name || "").trim().slice(0, 60);
  if (!nm) return { error: "Give the zone a name." };
  if (!/^#[0-9a-f]{6}$/i.test(color || "")) return { error: "Pick a color." };
  const sql = await db();
  const [dupe] = await sql<{ id: number }[]>`select id from zones where lower(name) = ${nm.toLowerCase()} and lower(color) = ${color.toLowerCase()} and id <> ${id}`;
  if (dupe) return { error: "Another zone already has that name and color. Change one so you can tell them apart." };
  await sql`update zones set name = ${nm}, color = ${color.toLowerCase()} where id = ${id}`;
  revalidatePath("/", "layout");
  return { ok: true };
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

export async function deleteZone(id: number) {
  await requireOwner();
  const sql = await db();
  await sql`delete from route_positions where client_id in (select id from clients where zone_id = ${id})`;
  await sql`delete from zones where id=${id}`;
  await reassignAllClients();
  revalidatePath("/", "layout");
  return { ok: true };
}

/* ---------- service ---------- */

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

/* ---------- can crew ---------- */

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

/* ---------- door knocking ---------- */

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

export async function savePayoutHandle(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const sql = await db();
  await sql`update users set payout_method=${s(f, "payout_method")}, payout_handle=${s(f, "payout_handle")} where id=${me.id}`;
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}

export async function setSignedBy(f: FormData) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const sql = await db();
  await sql`update clients set signed_by=${n(f, "signed_by")} where id=${n(f, "id")}`;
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

/** Owner-set walking order for one zone. Stops not in the list fall back to the shortest path. */
export async function saveRouteOrder(zoneId: number, clientIds: number[]): Promise<{ ok?: boolean; error?: string }> {
  await requireOwner();
  const sql = await db();
  const ids = clientIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  await sql.begin(async (tx) => {
    await tx`delete from route_positions where client_id in (select id from clients where zone_id = ${zoneId})`;
    for (let i = 0; i < ids.length; i++) await tx`insert into route_positions (client_id, position) values (${ids[i]}, ${i + 1}) on conflict (client_id) do update set position = excluded.position`;
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function clearRouteOrder(zoneId: number): Promise<{ ok?: boolean }> {
  await requireOwner();
  const sql = await db();
  await sql`delete from route_positions where client_id in (select id from clients where zone_id = ${zoneId})`;
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function saveOwnerSettings(_: FormState, f: FormData): Promise<FormState> {
  await requireOwner();
  const name = String(f.get("business_name") || "").trim().slice(0, 80);
  const price = Number(f.get("monthly_price"));
  const day = Number(f.get("payout_day"));
  const out = String(f.get("alert_out") || ""), inn = String(f.get("alert_in") || "");
  if (!name) return { error: "Add the business name." };
  if (!(price > 0 && price < 1000)) return { error: "The price doesn't look right." };
  if (!(Number.isInteger(day) && day >= 1 && day <= 28)) return { error: "Pick a payout day from 1 to 28." };
  if (!/^\d{2}:\d{2}$/.test(out) || !/^\d{2}:\d{2}$/.test(inn)) return { error: "Pick both alert times." };
  const cap = Number(f.get("zone_cap")), maxMi = Number(f.get("zone_max_miles"));
  if (!(Number.isInteger(cap) && cap >= 1 && cap <= 500)) return { error: "Customers per zone should be a whole number." };
  if (!(maxMi > 0 && maxMi <= 50)) return { error: "The zone size limit doesn't look right." };
  const zoneMin = Number(f.get("zone_min"));
  if (!(Number.isInteger(zoneMin) && zoneMin >= 1 && zoneMin <= cap)) return { error: "Smallest zone should be a whole number, no bigger than the max." };
  const runPay = Number(f.get("zone_run_pay"));
  if (!(runPay >= 0 && runPay <= 1000)) return { error: "Pay per zone run doesn't look right." };
  const runShare = Number(f.get("run_done_share") ?? 80);
  if (!(runShare >= 1 && runShare <= 100)) return { error: "The share of a zone that must be done should be from 1 to 100." };
  const offDay = Number(f.get("unpaid_off_day") ?? 5);
  if (!(Number.isInteger(offDay) && offDay >= 0 && offDay <= 28)) return { error: "Days late for unpaid customers should be from 0 to 28." };
  const sql = await db();
  for (const [k, v] of [["unpaid_off_day", String(offDay)], ["run_done_share", String(runShare)], ["business_name", name], ["monthly_price", String(price)], ["payout_day", String(day)], ["alert_out", out], ["alert_in", inn], ["zone_cap", String(cap)], ["zone_max_miles", String(maxMi)], ["zone_run_pay", String(runPay)], ["zone_min", String(zoneMin)]]) {
    await sql`insert into settings (key, value) values (${k}, ${v}) on conflict (key) do update set value = excluded.value`;
  }
  revalidatePath("/", "layout");
  return { ok: "Saved." };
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

/** Owner moves a customer into a zone (or out, to "Needs a zone"). Blocked if it breaks a zone rule. */
/**
 * Owner moving a house by hand. force: past the cap and distance limit (automatic zoning and signups still
 * respect them). force "day": also into a zone that runs on another day (the house then goes out on the zone's day).
 */
export async function moveClientZone(clientId: number, zoneId: number | null, force: boolean | "day" = false): Promise<{ ok?: boolean; error?: string; canForce?: boolean; dayConflict?: boolean }> {
  await requireOwner();
  const sql = await db();
  if (zoneId) {
    const why = await canMoveInto(zoneId, clientId, !!force, force === "day");
    if (why) {
      const dayOnly = !(await canMoveInto(zoneId, clientId, true, true));
      return { error: why, canForce: !(await canMoveInto(zoneId, clientId, true)), dayConflict: dayOnly };
    }
  }
  await sql`update clients set zone_id = ${zoneId} where id = ${clientId}`;
  await sql`delete from route_positions where client_id = ${clientId}`;
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Move several houses at once (owner). Each pair is house → zone (null = no zone). Stops at the first one blocked. */
export async function moveClients(moves: { id: number; zoneId: number | null }[], force: boolean | "day" = true): Promise<{ ok?: boolean; error?: string; dayConflict?: boolean; moved?: number }> {
  await requireOwner();
  let moved = 0;
  for (const m of moves.slice(0, 500)) {
    const r = await moveClientZone(m.id, m.zoneId, force);
    if (r.error) return { error: r.error, dayConflict: r.dayConflict, moved };
    moved++;
  }
  return { ok: true, moved };
}

export async function setZoneDay(zoneId: number, day: string | null): Promise<{ ok?: boolean; error?: string }> {
  await requireOwner();
  const sql = await db();
  if (!day || !["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].includes(day)) return { error: "Every zone needs a pickup day. Pick one." };
  if (day) {
    const [bad] = await sql<{ n: number }[]>`select count(*)::int as n from clients where zone_id = ${zoneId} and status <> 'cancelled' and garbage_day is distinct from ${day}`;
    if (bad.n) return { error: `${bad.n} ${bad.n === 1 ? "customer here has" : "customers here have"} a different pickup day. Move them first.` };
  }
  await sql`update zones set pickup_day = ${day} where id = ${zoneId}`;
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setZoneCrew(zoneId: number, userIds: number[]): Promise<{ ok?: boolean }> {
  await requireOwner();
  const sql = await db();
  const keep = await sql<{ user_id: number; flat_rate: number | null }[]>`select user_id, flat_rate from employee_zones where zone_id = ${zoneId}`;
  await sql`delete from employee_zones where zone_id = ${zoneId}`;
  for (const u of userIds) await sql`insert into employee_zones (user_id, zone_id, flat_rate) values (${u}, ${zoneId}, ${keep.find((k) => k.user_id === u)?.flat_rate ?? null})`;
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Door knocking: who knocks this area (turf). They see it outlined on their Knock map. */
export async function setTurfKnockers(turfId: number, userIds: number[]): Promise<{ ok?: boolean }> {
  await requireOwner();
  const sql = await db();
  await sql`delete from knocker_turfs where turf_id = ${turfId}`;
  for (const u of userIds.map(Number).filter(Boolean)) await sql`insert into knocker_turfs (user_id, turf_id) values (${u}, ${turfId}) on conflict do nothing`;
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Split: the picked houses become a new zone (same pickup day and crew), outlined around them. */
export async function splitZone(zoneId: number, clientIds: number[], name: string): Promise<{ ok?: boolean; error?: string; id?: number }> {
  await requireOwner();
  const sql = await db();
  const ids = clientIds.map(Number).filter(Boolean);
  const nm = (name || "").trim().slice(0, 60);
  if (!nm) return { error: "Name the new zone." };
  const [z] = await sql<{ color: string; pickup_day: string | null; flat_rate: number }[]>`select color, pickup_day, flat_rate from zones where id = ${zoneId}`;
  if (!z) return { error: "That zone is gone." };
  const pts = await sql<{ lat: number; lng: number }[]>`select lat, lng from clients where id = any(${ids}) and zone_id = ${zoneId} and lat is not null`;
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from clients where zone_id = ${zoneId} and status <> 'cancelled'`;
  if (!pts.length) return { error: "Pick at least one house." };
  if (pts.length >= n) return { error: "Leave at least one house in the old zone." };
  const { minSize } = await zoneRules();
  if (pts.length < minSize || n - pts.length < minSize) return { error: `Both zones need at least ${minSize} houses (that would make ${pts.length} and ${n - pts.length}).` };
  const pad = 0.0004;
  const la = pts.map((p) => p.lat), lo = pts.map((p) => p.lng);
  const box = [[Math.max(...la) + pad, Math.min(...lo) - pad], [Math.max(...la) + pad, Math.max(...lo) + pad], [Math.min(...la) - pad, Math.max(...lo) + pad], [Math.min(...la) - pad, Math.min(...lo) - pad]];
  const colors = ["#9333ea", "#ea580c", "#0d9488", "#db2777", "#4f46e5", "#65a30d"];
  const [nz] = await sql<{ id: number }[]>`insert into zones (name, color, polygon, flat_rate, pickup_day) values (${nm}, ${colors[Math.floor(Math.random() * colors.length)]}, ${sql.json(box)}, ${z.flat_rate}, ${z.pickup_day}) returning id`;
  await sql`update clients set zone_id = ${nz.id} where id = any(${ids}) and zone_id = ${zoneId}`;
  // Reshape the old zone around the houses it kept, so the two outlines don't overlap.
  const rest = await sql<{ lat: number; lng: number }[]>`select lat, lng from clients where zone_id = ${zoneId} and lat is not null`;
  if (rest.length) {
    const rl = rest.map((p) => p.lat), rg = rest.map((p) => p.lng);
    await sql`update zones set polygon = ${sql.json([[Math.max(...rl) + pad, Math.min(...rg) - pad], [Math.max(...rl) + pad, Math.max(...rg) + pad], [Math.min(...rl) - pad, Math.max(...rg) + pad], [Math.min(...rl) - pad, Math.min(...rg) - pad]])} where id = ${zoneId}`;
  }
  await sql`delete from route_positions where client_id = any(${ids})`;
  await sql`insert into employee_zones (user_id, zone_id) select user_id, ${nz.id} from employee_zones where zone_id = ${zoneId}`;
  revalidatePath("/", "layout");
  return { ok: true, id: nz.id };
}

/** Merge zone B into A, only if the result still fits the cap, span and pickup day. */
export async function mergeZones(aId: number, bId: number): Promise<{ ok?: boolean; error?: string }> {
  await requireOwner();
  if (aId === bId) return { error: "Pick two different zones." };
  const sql = await db();
  const { cap, maxMiles } = await zoneRules();
  const zs = await sql<{ id: number; name: string; pickup_day: string | null; polygon: [number, number][] }[]>`select id, name, pickup_day, polygon from zones where id in (${aId}, ${bId})`;
  const a = zs.find((z) => z.id === aId), b = zs.find((z) => z.id === bId);
  if (!a || !b) return { error: "That zone is gone." };
  const cs = await sql<{ lat: number | null; lng: number | null; garbage_day: string | null }[]>`select lat, lng, garbage_day from clients where zone_id in (${aId}, ${bId}) and status <> 'cancelled'`;
  if (cs.length > cap) return { error: `Together they'd have ${cs.length} customers (limit ${cap}).` };
  const days = new Set(cs.map((c) => c.garbage_day).filter(Boolean));
  if (days.size > 1) return { error: "They pick up on different days, so they can't be one zone." };
  const span = spanMiles(cs.filter((c) => c.lat != null).map((c) => [c.lat!, c.lng!]));
  if (span > maxMiles) return { error: `Together they'd stretch ${span.toFixed(2)} mi across (limit ${maxMiles} mi).` };
  const all = [...(a.polygon || []), ...(b.polygon || [])];
  const la = all.map((p) => p[0]), lo = all.map((p) => p[1]);
  const box = all.length ? [[Math.max(...la), Math.min(...lo)], [Math.max(...la), Math.max(...lo)], [Math.min(...la), Math.max(...lo)], [Math.min(...la), Math.min(...lo)]] : [];
  await sql.begin(async (tx) => {
    await tx`update clients set zone_id = ${aId} where zone_id = ${bId}`;
    await tx`insert into employee_zones (user_id, zone_id) select user_id, ${aId} from employee_zones where zone_id = ${bId} on conflict do nothing`;
    await tx`update zones set polygon = ${tx.json(box)}, pickup_day = coalesce(pickup_day, ${b.pickup_day}) where id = ${aId}`;
    await tx`delete from zones where id = ${bId}`;
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

/* ---------- new employee sign-up links ---------- */

export type InviteInput = {
  equity?: number; role: "employee" | "knocker" | "owner"; name: string; phone: string; email: string; pay_type: string; rate: number; first: number; monthly: number; zone_ids: number[]; turf_ids: number[]; note: string };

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

/** Payouts "Mark paid": records the payment right away and returns its id so it can be undone for 10 seconds. */
export async function markPaid(f: FormData): Promise<{ id?: number; error?: string }> {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return { error: PIN_NEEDED };
  const sql = await db();
  const amount = n(f, "amount");
  if (!amount || amount <= 0) return {};
  const kind = s(f, "kind") === "royalty" ? "royalty" : "pay";
  const userId = n(f, "user_id");
  const pay = asPayday(s(f, "p"));
  if (!pay || !userId) return { error: "Pick a pay period." };
  // What they earned is worked out here, not sent by the page, and kept with the payment so the period stays as it was.
  const r = await periodPay(pay);
  if (r.inProgress) return { error: "That pay period hasn't ended yet." };
  const line = kind === "pay" ? r.crew.find((c) => c.u.id === userId) : r.kn.find((c) => c.k.id === userId);
  if (!line) return { error: "They have nothing to be paid for in that period." };
  const note = `${shortDay(r.per.from)} – ${shortDay(r.per.to)} ${kind === "pay" ? "pay" : "door knocking"} ${r.per.tag}`;
  const [row] = await sql<{ id: number }[]>`insert into payouts (user_id, amount, paid_on, note, kind, period_from, earned)
    values (${userId}, ${amount}, ${todayISO()}, ${note}, ${kind}, ${r.per.from}, ${line.earned}) returning id`;
  revalidatePath("/", "layout");
  return { id: row.id };
}

/** Take back a payment recorded by mistake (Payouts, "Payments made"). */
export async function removePayout(f: FormData) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const sql = await db();
  const id = n(f, "id") ?? 0;
  const [p] = await sql<{ amount: number; paid_on: string; name: string | null }[]>`select p.amount, p.paid_on::text, u.name from payouts p left join users u on u.id = p.user_id where p.id = ${id}`;
  if (p) await binRow("payouts", id, `${money(p.amount)} paid to ${p.name ?? "someone"}, ${p.paid_on}`, me.name);
  revalidatePath("/", "layout");
}

/** Undo a just-made payment (the Undo button after Mark paid). */
export async function undoPayout(id: number) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const sql = await db();
  await sql`delete from payouts where id = ${id} and created_at > now() - interval '2 minutes'`;
  revalidatePath("/", "layout");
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

/* ---------- business expenses (Financial status > Costs) ---------- */

function expenseFields(f: FormData) {
  const name = s(f, "name"), amount = n(f, "amount"), spent_on = s(f, "spent_on");
  if (!name) return { error: "Give the expense a name." } as const;
  if (amount == null || amount <= 0) return { error: "Enter an amount above $0." } as const;
  if (spent_on && !/^\d{4}-\d{2}-\d{2}$/.test(spent_on)) return { error: "Pick a date." } as const;
  return { row: { name, amount, spent_on: spent_on ?? todayISO(), category: s(f, "category"), note: s(f, "note") } } as const;
}

export async function addExpense(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireOwner();
  const v = expenseFields(f);
  if ("error" in v) return { error: v.error };
  const sql = await db();
  await sql`insert into expenses ${sql({ ...v.row, created_by: me.id })}`;
  revalidatePath("/owner/money", "layout");
  return { ok: `Added ${v.row.name}.` };
}

export async function updateExpense(_: FormState, f: FormData): Promise<FormState> {
  await requireOwner();
  const v = expenseFields(f);
  if ("error" in v) return { error: v.error };
  const sql = await db();
  await sql`update expenses set ${sql(v.row)} where id = ${n(f, "id")}`;
  revalidatePath("/owner/money", "layout");
  return { ok: "Saved." };
}

export async function deleteExpense(f: FormData) {
  const me = await requireOwner();
  const sql = await db();
  const id = n(f, "id") ?? 0;
  const [x] = await sql<{ amount: number; spent_on: string; label: string | null }[]>`select amount, spent_on::text, name as label from expenses where id = ${id}`;
  if (x) await binRow("expenses", id, `${money(x.amount)} cost${x.label ? `, ${x.label}` : ""}, ${x.spent_on}`, me.name);
  revalidatePath("/owner/money", "layout");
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

/** Owner PIN: unlock changing employee and customer details on this device for a few minutes. */
export async function unlockEditing(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireOwner();
  const r = await unlockWithPin(me.id, (s(f, "pin") ?? "").replace(/\D/g, ""));
  if (r.error) return { error: r.error };
  revalidatePath("/", "layout");
  return { ok: "Unlocked." };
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

/* ---------- stop switches and things that failed (owner Settings) ---------- */

/** Owner: stop or restart card payments, customer emails or the sign-up text. Needs the owner PIN. Works at once. */
export async function flipSwitch(which: string, stop: boolean): Promise<{ ok?: boolean; error?: string; note?: string }> {
  const me = await requireOwner();
  // Thomas, 2026-12-14: these controls are for the PIN holder only, so with no PIN set they stay locked.
  if (!(await ownerControlsOpen(me.id))) return { error: PIN_NEEDED };
  if (!(SWITCHES as readonly string[]).includes(which)) return { error: "Something went wrong." };
  let note: string | undefined;
  if (which === "payments") {
    // Stopping: shut the door first, then pause what is already running. Starting: the other way round.
    if (stop) await setSwitch("payments", true, me.name);
    const r = await pauseAllAutopay(stop);
    if (!stop) await setSwitch("payments", false, me.name);
    const n = (x: number) => `${x} ${x === 1 ? "customer's" : "customers'"} autopay`;
    note = r.failed ? `${n(r.failed)} could not be ${stop ? "paused" : "started again"}. See Needs a look above.` : r.done ? `${n(r.done)} ${stop ? "paused" : "started again"} in Stripe.` : undefined;
  } else await setSwitch(which as Switch, stop, me.name);
  revalidatePath("/", "layout");
  return { ok: true, note };
}

/** Owner: also text the owners when a payment problem or a pile of failed sends is found. Needs the owner PIN. */
export async function setAlertTexts(f: FormData) {
  const me = await requireOwner();
  if (!(await ownerControlsOpen(me.id))) return;
  const sql = await db();
  await sql`insert into settings (key, value) values ('alert_texts', ${s(f, "on") === "1" ? "1" : "0"}) on conflict (key) do update set value = excluded.value`;
  revalidatePath("/owner/settings");
}

/** Owner: send a customer their sign-up link again from the failures list, and clear the failure if it went. */
export async function retryFailure(f: FormData) {
  const me = await requireOwner();
  if (!(await ownerControlsOpen(me.id))) return;
  const id = n(f, "id"), clientId = n(f, "client");
  if (!id || !clientId) return;
  const r = await sendWelcome(clientId);
  if (r && (r.email || r.sms)) await resolveFailure(id);
  revalidatePath("/owner/settings");
}

/** Owner: clear a failed payment message, email or text off the list once it's been looked at. */
export async function dismissFailure(f: FormData) {
  const me = await requireOwner();
  if (!(await ownerControlsOpen(me.id))) return;
  const id = n(f, "id");
  if (id) await resolveFailure(id);
  revalidatePath("/owner/settings");
}

/** Owner: a customer on the "paid but autopay isn't on" list has been checked. */
export async function dismissAutopayMissing(f: FormData) {
  const me = await requireOwner();
  if (!(await ownerControlsOpen(me.id))) return;
  const id = n(f, "id");
  if (!id) return;
  const sql = await db();
  await sql`insert into settings (key, value) values (${"autopay_ok:" + id}, ${new Date().toISOString()}) on conflict (key) do nothing`;
  revalidatePath("/owner/settings");
}
