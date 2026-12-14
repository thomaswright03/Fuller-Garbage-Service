"use server";

import bcrypt from "bcryptjs";
import { stopped } from "@/lib/switches";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { BRAND, emailHtml, emailOn, sendEmail } from "@/lib/notify";
import { clientsForUsername, currentCustomer, customerById, endCustomerSession, makeToken, parseUsername, startCustomerSession, startLink, spendToken } from "@/lib/customer";
import { cancelAutopay, checkoutUrl, stripeOn } from "@/lib/stripe";

export type MyState = { error?: string; ok?: string } | undefined;

const s = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
};

const MAX_TRIES = 8;
const LOCK_MINUTES = 15;

/** Customer sign-in: the email or phone on their account, and their password. */
export async function customerLogin(_: MyState, f: FormData): Promise<MyState> {
  const typed = s(f, "username"), password = s(f, "password");
  const u = parseUsername(typed);
  if (!u || !password) return { error: "Enter your email or phone number, and your password." };
  const sql = await db();
  // Slow down guessing: a handful of wrong tries locks that username for a few minutes.
  const key = `cust_tries:${u.email ?? u.phone}`;
  const [r] = await sql<{ value: string }[]>`select value from settings where key = ${key}`;
  let tries = { n: 0, at: 0 };
  try { if (r) tries = JSON.parse(r.value); } catch { /* start over */ }
  if (Date.now() - tries.at > LOCK_MINUTES * 60_000) tries = { n: 0, at: 0 };
  if (tries.n >= MAX_TRIES) return { error: "Too many wrong tries. Wait 15 minutes, or use Forgot password." };
  let found: number | null = null;
  for (const c of await clientsForUsername(typed)) {
    if (c.password_hash && (await bcrypt.compare(password, c.password_hash))) { found = c.id; break; }
  }
  if (!found) {
    await sql`insert into settings (key, value) values (${key}, ${JSON.stringify({ n: tries.n + 1, at: Date.now() })}) on conflict (key) do update set value = excluded.value`;
    return { error: "That email or phone and password don't match. First time here? Use the link we sent you, or tap Forgot password." };
  }
  await sql`delete from settings where key = ${key}`;
  await sql`update customer_accounts set last_login_at = now() where client_id = ${found}`;
  await startCustomerSession(found);
  redirect("/my");
}

export async function customerLogout() {
  await endCustomerSession();
  redirect("/my/login");
}

/** Forgot password (and first-time set-up): emails a link to pick a new password. Says the same thing whether or not we know them. */
export async function requestReset(_: MyState, f: FormData): Promise<MyState> {
  const typed = s(f, "username");
  if (!parseUsername(typed)) return { error: "Enter the email or phone number we have for you." };
  if (!emailOn()) return { error: "Email isn't set up yet. Ask us to send you a new link." };
  const sql = await db();
  for (const c of (await clientsForUsername(typed)).slice(0, 2)) {
    if (!c.email) continue;
    // At most one reset email every two minutes per customer.
    const [recent] = await sql`select 1 from customer_tokens where client_id = ${c.id} and kind = 'reset' and created_at > now() - interval '2 minutes'`;
    if (recent) continue;
    const link = startLink(await makeToken(c.id, "reset"));
    const mail = emailHtml({
      heading: "Pick a new password",
      lines: ["Someone asked to reset the password for your account. Tap the button to choose a new one. The link works for one hour.", "If that wasn't you, ignore this email and nothing changes."],
      button: { label: "Choose a new password", url: link },
      footer: BRAND,
    });
    await sendEmail({ to: c.email, subject: `${BRAND}: reset your password`, ...mail, clientId: c.id, what: "A password reset email didn't send" });
  }
  return { ok: "If we have that on file, we just emailed a link to pick a new password. It can take a minute, and check your spam folder." };
}

/** The page behind a welcome or reset link: sets the password and signs them in. New customers go on to add a card. */
export async function setPassword(_: MyState, f: FormData): Promise<MyState> {
  const token = s(f, "token"), password = s(f, "password"), again = s(f, "again");
  if (!token) return { error: "That link is no good any more. Ask for a new one." };
  if (!password || password.length < 8) return { error: "Use at least 8 characters." };
  if (password !== again) return { error: "Those two passwords don't match." };
  const t = await spendToken(token);
  if (!t) return { error: "That link has expired or was already used. Tap Forgot password to get a new one." };
  const sql = await db();
  const hash = await bcrypt.hash(password, 10);
  await sql`insert into customer_accounts (client_id, password_hash, last_login_at) values (${t.client_id}, ${hash}, now())
    on conflict (client_id) do update set password_hash = excluded.password_hash, last_login_at = now()`;
  await startCustomerSession(t.client_id);
  let next = "/my";
  if (t.kind === "welcome" && stripeOn()) {
    const c = await customerById(t.client_id);
    if (c && c.status !== "cancelled") {
      try { next = await checkoutUrl(c, f.get("autopay") === "1"); } catch (e) { console.error("Checkout after sign-up failed:", e); next = "/my?card=1"; }
    }
  }
  redirect(next);
}

export async function changeCustomerPassword(_: MyState, f: FormData): Promise<MyState> {
  const me = await currentCustomer();
  if (!me) return { error: "You're signed out." };
  const cur = s(f, "current"), next = s(f, "next");
  if (!cur || !next) return { error: "Fill in both boxes." };
  if (next.length < 8) return { error: "Use at least 8 characters." };
  const sql = await db();
  const [a] = await sql<{ password_hash: string }[]>`select password_hash from customer_accounts where client_id = ${me.id}`;
  if (!a || !(await bcrypt.compare(cur, a.password_hash))) return { error: "Current password is wrong." };
  await sql`update customer_accounts set password_hash = ${await bcrypt.hash(next, 10)} where client_id = ${me.id}`;
  return { ok: "Password changed." };
}

/** Pay this month's bill, with or without turning autopay on. Sends them to Stripe. */
export async function startCheckout(_: MyState, f: FormData): Promise<MyState> {
  const me = await currentCustomer();
  if (!me) return { error: "You're signed out." };
  if (!stripeOn()) return { error: "Card payments aren't set up yet." };
  if (me.status === "cancelled") return { error: "This account is cancelled." };
  if (await stopped("payments")) return { error: "Card payments are paused right now. Nothing was charged. Please try again later." };
  let url: string;
  try {
    url = await checkoutUrl(me, f.get("autopay") === "1");
  } catch (e) {
    console.error("Checkout failed:", e);
    return { error: "We couldn't open the payment page. Try again in a minute." };
  }
  redirect(url);
}

export async function stopAutopay(): Promise<MyState> {
  const me = await currentCustomer();
  if (!me) return { error: "You're signed out." };
  try {
    await cancelAutopay(me);
  } catch (e) {
    console.error("Cancel autopay failed:", e);
    return { error: "We couldn't turn autopay off. Try again in a minute." };
  }
  revalidatePath("/my");
  return { ok: "Autopay is off. Your card won't be charged again." };
}

export async function setUpdates(f: FormData) {
  const me = await currentCustomer();
  if (!me) return;
  const sql = await db();
  await sql`update clients set notify_email = ${f.get("on") === "1"} where id = ${me.id}`;
  revalidatePath("/my");
}
