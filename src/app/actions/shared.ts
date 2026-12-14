import "server-only";
import { db } from "@/lib/db";
import { customerById } from "@/lib/customer";
import { cancelAutopay } from "@/lib/stripe";
import { recordFailure } from "@/lib/failures";
import { MONTHLY_PRICE } from "@/lib/util";

/** Helpers the action files share. Not actions themselves: nothing here can be called from the browser. */

/** A person's name off a form with separate First name and Last name boxes (or one older "name" box). */
export const personName = (f: FormData) => {
  const pick = (k: string) => { const v = f.get(k); return typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, 40) : ""; };
  const first = pick("first_name"), last = pick("last_name");
  const name = f.has("first_name") || f.has("last_name") ? `${first} ${last}`.trim() : s(f, "name") ?? "";
  return { first, last, name: name || null, split: f.has("first_name") || f.has("last_name") };
};

export const s = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
};

export const n = (f: FormData, k: string) => {
  const v = s(f, k);
  if (v == null) return null;
  const x = Number(v.replace(/[$,]/g, ""));
  return Number.isFinite(x) ? x : null;
};

export type FormState = { error?: string; ok?: string; leadId?: number } | undefined;

/**
 * The price a new customer is signed up at: the one in owner Settings at that moment ($30 if none is saved).
 * It is written once, at sign-up. Editing a customer never changes their price; weekly_price is kept in step for older code.
 */
export async function signupPrice() {
  const sql = await db();
  const [r] = await sql<{ value: string }[]>`select value from settings where key = 'monthly_price'`;
  const p = r && Number(r.value) > 0 ? Number(r.value) : MONTHLY_PRICE;
  return { monthly_price: p, weekly_price: Math.round((p * 12 / 52) * 100) / 100 };
}

/** One key per house for the sign-up lock: the street line with spacing, punctuation and case removed. */
export const houseKey = (address: string) => "house:" + address.split(",")[0].replace(/[^a-zA-Z0-9]/g, "").toLowerCase();

/**
 * Is this house already a customer? Matches the same address (ignoring spacing, punctuation and case), or a pin
 * within a few yards with the same house number. Returns the message to show, or null.
 */
export async function sameHouse(address: string, lat: number | null, lng: number | null, within?: Awaited<ReturnType<typeof db>>): Promise<string | null> {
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
export function cansPhoto(f: FormData): { ok: true; url: string | null } | { ok: false; error: string } {
  const url = s(f, "cans_photo");
  if (!url) return { ok: true, url: null };
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url) || url.length > 700_000) return { ok: false, error: "That can photo didn't work. Take it again." };
  return { ok: true, url };
}

/** A photo data URL from the browser, or null if missing/invalid. */
export function photoUrl(url: string | null | undefined): string | null {
  return url && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url) && url.length <= 700_000 ? url : null;
}

export const CANS_PHOTO_NEEDED = "Take a picture of where the cans are kept before signing them up.";

/** A customer who leaves must not keep being charged: turns their card autopay off. False if Stripe would not do it. */
export async function stopCard(clientId: number): Promise<boolean> {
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

export type InviteInput = {
  equity?: number; role: "employee" | "knocker" | "owner"; name: string; phone: string; email: string; pay_type: string; rate: number; first: number; monthly: number; zone_ids: number[]; turf_ids: number[]; note: string };
