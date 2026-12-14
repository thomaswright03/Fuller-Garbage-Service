"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { PIN_NEEDED, ownerControlsOpen } from "@/lib/pin";
import { requireOwner } from "@/lib/auth";
import { sendWelcome } from "@/lib/customer";
import { pauseAllAutopay } from "@/lib/stripe";
import { resolveFailure } from "@/lib/failures";
import { SWITCHES, setSwitch, type Switch } from "@/lib/switches";
import { n, s, type FormState } from "./shared";

/* Owner Settings: business settings, stop switches and the failures list. */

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
