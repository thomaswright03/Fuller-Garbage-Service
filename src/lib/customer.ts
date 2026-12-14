import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { BRAND, appUrl, emailHtml, emailOn, sendEmail, sendSms, smsOn } from "./notify";
import { stopped } from "./switches";
import { MONTHLY_PRICE, TZ } from "./util";

/**
 * The customer portal (/my): the fourth sign-in, for the people whose cans we move. An account is a
 * password attached to a customers row; the username is whatever email or phone is on that row.
 */
const COOKIE = "customer_session";

export type Customer = {
  id: number;
  name: string;
  address: string;
  email: string | null;
  phone: string | null;
  status: string;
  cans: number;
  garbage_day: string | null;
  recycling_day: string | null;
  pickup_day: string | null;
  price: number;
  notify_email: boolean;
  start_date: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  stripe_mode: string | null;
};

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET is not set");
  return s;
}

export async function startCustomerSession(clientId: number) {
  const token = await new SignJWT({ cid: clientId }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("60d").sign(new TextEncoder().encode(secret()));
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 60 });
}

export async function endCustomerSession() {
  (await cookies()).delete(COOKIE);
}

export async function customerById(id: number): Promise<Customer | null> {
  const sql = await db();
  const [c] = await sql<Customer[]>`
    select c.id, c.name, c.address, c.email, c.phone, c.status, c.cans, c.garbage_day, c.recycling_day,
      coalesce(z.pickup_day, c.garbage_day) as pickup_day, coalesce(c.monthly_price, (select nullif(value, '')::numeric from settings where key = 'monthly_price'), ${MONTHLY_PRICE})::float as price, c.notify_email,
      to_char(coalesce(c.start_date, c.created_at::date), 'YYYY-MM-DD') as start_date,
      c.stripe_customer_id, c.stripe_subscription_id, c.stripe_mode
    from clients c left join zones z on z.id = c.zone_id where c.id = ${id}`;
  return c ?? null;
}

/** The signed-in customer, or null. Only people with an account (a set password) count. */
export async function currentCustomer(): Promise<Customer | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  // Only a bad or expired sign-in means "signed out"; a database problem is thrown (see the error page).
  let id: number;
  try {
    id = Number((await jwtVerify(token, new TextEncoder().encode(secret()))).payload.cid);
  } catch {
    return null;
  }
  if (!id) return null;
  const sql = await db();
  const [a] = await sql`select 1 from customer_accounts a join clients c on c.id = a.client_id where a.client_id = ${id} and c.deleted_at is null`;
  return a ? await customerById(id) : null;
}

export async function requireCustomer(): Promise<Customer> {
  const c = await currentCustomer();
  if (!c) redirect("/my/login");
  return c;
}

/** What someone typed as a username: an email, or a phone number as its last 10 digits. */
export function parseUsername(typed: string | null | undefined): { email?: string; phone?: string } | null {
  const t = (typed || "").trim().toLowerCase();
  if (!t) return null;
  if (t.includes("@")) return { email: t };
  const d = t.replace(/\D/g, "");
  return d.length >= 10 ? { phone: d.slice(-10) } : null;
}

/** Customers rows that go with this email or phone (usually one; a person with two houses has two). */
export async function clientsForUsername(typed: string | null | undefined): Promise<{ id: number; email: string | null; password_hash: string | null }[]> {
  const u = parseUsername(typed);
  if (!u) return [];
  const sql = await db();
  return sql<{ id: number; email: string | null; password_hash: string | null }[]>`
    select c.id, c.email, a.password_hash from clients c left join customer_accounts a on a.client_id = c.id
    where ${u.email ? sql`lower(trim(c.email)) = ${u.email}` : sql`right(regexp_replace(coalesce(c.phone, ''), '\\D', '', 'g'), 10) = ${u.phone!}`}
      and c.deleted_at is null
    order by (c.status = 'active') desc, c.id desc limit 5`;
}

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

/** Makes a one-time link token. welcome: 30 days (sent at sign-up). reset: 1 hour. */
export async function makeToken(clientId: number, kind: "welcome" | "reset"): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  const sql = await db();
  await sql`insert into customer_tokens (client_id, token_hash, kind, expires_at) values (${clientId}, ${hashOf(token)}, ${kind}, now() + ${kind === "welcome" ? "30 days" : "1 hour"}::interval)`;
  return token;
}

export async function tokenClient(token: string): Promise<{ client_id: number; kind: string } | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const sql = await db();
  const [t] = await sql<{ client_id: number; kind: string }[]>`select client_id, kind from customer_tokens where token_hash = ${hashOf(token)} and used_at is null and expires_at > now()`;
  return t ?? null;
}

/** Spends the link: that one and every other open link for the customer stop working. */
export async function spendToken(token: string): Promise<{ client_id: number; kind: string } | null> {
  const t = await tokenClient(token);
  if (!t) return null;
  const sql = await db();
  await sql`update customer_tokens set used_at = now() where client_id = ${t.client_id} and used_at is null`;
  return t;
}

export const startLink = (token: string) => `${appUrl()}/my/start/${token}`;

/**
 * Sign-up message: one email and one text, each with the link that opens their account. Sent once when a
 * door knocker signs the customer up, and again whenever an owner taps "Send the link again".
 */
export async function sendWelcome(clientId: number): Promise<{ email: boolean; sms: boolean; link: string } | null> {
  const c = await customerById(clientId);
  if (!c) return null;
  const link = startLink(await makeToken(clientId, "welcome"));
  const first = c.name.trim().split(/\s+/)[0] || "there";
  const mail = emailHtml({
    heading: `Welcome to ${BRAND}, ${first}`,
    lines: [
      `Thanks for signing up. We take your cans to the curb the night before pickup and bring them back after, at ${c.address.split(",")[0]}.`,
      "Your account is ready. Pick a password, add a card for the $" + c.price.toFixed(0) + " a month, and you're set. You'll get an update each time your cans go out and come back, usually with a photo.",
    ],
    button: { label: "Set up my account", url: link },
    footer: `This link is just for you and works for 30 days. ${BRAND}`,
  });
  const [email, sms] = await Promise.all([
    c.email && emailOn() ? sendEmail({ to: c.email, subject: `Welcome to ${BRAND}: set up your account`, ...mail, clientId, what: `Welcome email to ${c.name} didn't send` }) : false,
    c.phone && smsOn() ? sendSms(c.phone, `${BRAND}: thanks for signing up, ${first}! Set your password and add your card here: ${link}`, { clientId, what: `Sign-up text to ${c.name} didn't send` }) : false,
  ]);
  if (email || sms) {
    const sql = await db();
    await sql`update clients set welcome_sent_at = now() where id = ${clientId}`;
  }
  return { email, sms, link };
}

/** A photo address that works without signing in (for emails): the key is a signature of the stop's id. */
export function photoKey(serviceId: number): string {
  return createHmac("sha256", secret()).update(`stop-photo:${serviceId}`).digest("hex").slice(0, 32);
}
export function photoKeyOk(serviceId: number, key: string | null): boolean {
  if (!key) return false;
  const a = Buffer.from(photoKey(serviceId)), b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** "Tue, Dec 15 at 6:42 PM" in the business's time zone. */
export function whenText(d: Date | string): string {
  const x = new Date(d);
  const day = x.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: TZ });
  const time = x.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
  return `${day} at ${time}`;
}

/** Stops finished 2 minutes to 24 hours ago whose customer should have had an update email and has not. */
export async function missedNotices(limit = 10): Promise<{ client_id: number; date: string; kind: "out" | "in" }[]> {
  const sql = await db();
  return sql<{ client_id: number; date: string; kind: "out" | "in" }[]>`
    select s.client_id, s.service_date::text as date, s.kind
    from services s join clients c on c.id = s.client_id
    where s.created_at between now() - interval '24 hours' and now() - interval '2 minutes'
      and c.email is not null and c.email <> '' and c.notify_email
      and not exists (select 1 from customer_notices n where n.client_id = s.client_id and n.service_date = s.service_date and n.kind = s.kind and n.status = s.status)
      and not exists (select 1 from failures f where f.client_id = s.client_id and f.kind = 'email' and f.resolved_at is null and f.created_at > now() - interval '24 hours')
    order by s.created_at limit ${limit}`;
}

/**
 * Catches up on update emails that never went out, for example because the server stopped a request before
 * its email was sent. Runs after each crew tap, so a lost email goes out with the next stop instead of never.
 */
export async function sendMissedNotices(): Promise<number> {
  try {
    if (!emailOn() || (await stopped("emails"))) return 0;
    const rows = await missedNotices();
    for (const r of rows) await notifyStop(r.client_id, r.date, r.kind);
    return rows.length;
  } catch (e) {
    console.error("sendMissedNotices failed:", e);
    return 0;
  }
}

/**
 * Tells the customer their cans went out or came back (or that we couldn't get to them), with the photo.
 * Once per stop per day, email only, and only if they have an email and haven't turned updates off.
 */
export async function notifyStop(clientId: number, date: string, kind: "out" | "in", stamp?: string): Promise<void> {
  try {
    if (!emailOn() || (await stopped("emails"))) return;
    const sql = await db();
    const [s] = await sql<{ id: number; status: string; skip_reason: string | null; has_photo: boolean; created_at: Date; photo_at: Date | null; email: string | null; notify_email: boolean; name: string; address: string }[]>`
      select s.id, s.status, s.skip_reason, (s.photo is not null) as has_photo, s.created_at, s.photo_at, c.email, c.notify_email, c.name, c.address
      from services s join clients c on c.id = s.client_id
      where s.client_id = ${clientId} and s.service_date = ${date} and s.kind = ${kind}`;
    if (!s || !s.email || !s.notify_email) return;
    // Undone, or changed since the tap this message is for: a newer tap sends its own.
    if (stamp && new Date(s.created_at).toISOString() !== stamp) return;
    const first = await sql`insert into customer_notices (client_id, service_date, kind, status) values (${clientId}, ${date}, ${kind}, ${s.status}) on conflict do nothing returning 1`;
    if (!first.length) return;
    const street = s.address.split(",")[0];
    const when = whenText(s.created_at);
    const done = s.status === "done";
    const heading = done ? (kind === "out" ? "Your cans are at the curb" : "Your cans are back in their spot") : kind === "out" ? "We couldn't take your cans out" : "We couldn't bring your cans back";
    const lines = done
      ? [kind === "out" ? `We took your cans to the curb at ${street} on ${when}, ready for pickup.` : `We brought your cans back up at ${street} on ${when}.`]
      : [`We stopped by ${street} on ${when} but couldn't get to your cans${s.skip_reason && s.skip_reason !== "Other" ? `: ${s.skip_reason.toLowerCase()}` : ""}.`, kind === "out" ? "If you can, please roll them out yourself this time. Sorry about that." : "Sorry about that."];
    const mail = emailHtml({
      heading, lines,
      photo: s.has_photo ? { url: `${appUrl()}/my/photo/${s.id}?k=${photoKey(s.id)}`, caption: `Photo taken ${whenText(s.photo_at ?? s.created_at)}. You can view it for 24 hours.` } : null,
      button: { label: "See your updates", url: `${appUrl()}/my` },
    });
    const ok = await sendEmail({ to: s.email, subject: `${heading} · ${when}`, ...mail, clientId, what: `Can update email to ${s.name} didn't send` });
    if (!ok) await sql`delete from customer_notices where client_id = ${clientId} and service_date = ${date} and kind = ${kind} and status = ${s.status}`;
  } catch (e) {
    console.error("notifyStop failed:", e);
  }
}
