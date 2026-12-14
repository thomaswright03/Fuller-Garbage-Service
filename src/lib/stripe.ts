import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "./db";
import { customerById, type Customer } from "./customer";
import { BRAND, appUrl, emailHtml, sendEmail } from "./notify";
import { TZ, todayISO } from "./util";
import { recordFailure } from "./failures";
import { stopped } from "./switches";

/**
 * Card payments through Stripe. Off until STRIPE_SECRET_KEY is set in Vercel; STRIPE_WEBHOOK_SECRET lets
 * Stripe tell us about charges (autopay each month, failures, refunds).
 *
 * Every successful charge becomes a row in `payments` with for_month set, which is the same thing the owner's
 * Payments page ticks off by hand. So door knocker pay and the crew's unpaid-customer rule follow along.
 *
 * Autopay is a Stripe subscription that renews one month after the customer's payment, on that same day
 * each month (Thomas, 2026-12-14: not on the 1st). When this month is still unpaid the customer pays it as a
 * normal payment that saves the card, and the subscription is created right after from that card.
 */
export const stripeOn = () => !!process.env.STRIPE_SECRET_KEY;
const mode = () => ((process.env.STRIPE_SECRET_KEY || "").startsWith("sk_live") || (process.env.STRIPE_SECRET_KEY || "").startsWith("rk_live") ? "live" : "test");

type Params = Record<string, string | number | undefined | null>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obj = Record<string, any>;

export async function stripe(path: string, params?: Params, opts: { method?: "GET" | "POST" | "DELETE"; idem?: string } = {}): Promise<Obj> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe is not set up.");
  const method = opts.method ?? (params ? "POST" : "GET");
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v != null) body.set(k, String(v));
  const r = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}), ...(opts.idem ? { "Idempotency-Key": opts.idem } : {}) },
    body: method === "POST" ? body : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const j = (await r.json()) as Obj;
  if (!r.ok) throw Object.assign(new Error(j?.error?.message || `Stripe error ${r.status}`), { code: j?.error?.code as string | undefined });
  return j;
}

export const prettyDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
export const monthLabel = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/**
 * When autopay next charges: the same day of the month as the payment it follows, in the first month after
 * today (9am Phoenix time). Paid December 14 -> January 14, then the 14th of every month. A day the month
 * doesn't have (the 31st in a 30-day month) falls on that month's last day.
 */
export function renewDate(paidOn: string): string {
  const day = Number(paidOn.slice(8, 10)) || 1;
  const today = todayISO();
  let [y, m] = today.split("-").map(Number);
  for (let i = 0; i < 3; i++) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const iso = `${y}-${String(m).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
    if (iso > today && iso > paidOn) return iso;
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return today;
}
/**
 * Unix time for Stripe's billing_cycle_anchor: 9am Phoenix on the renew day. Stripe refuses an anchor later
 * than one month from this moment, so a payment made before 9am lands a few minutes inside that limit instead.
 */
function renewAnchor(paidOn: string, at: number = Date.now()): number {
  const want = Math.floor(Date.parse(`${renewDate(paidOn)}T16:00:00Z`) / 1000);
  // `at` is the moment the payment was made, not "right now", so every retry of the same request sends the same value.
  const now = new Date(Math.min(at, Date.now()));
  const y = now.getUTCFullYear(), m = now.getUTCMonth() + 1;
  const day = Math.min(now.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate());
  const limit = Math.floor(Date.UTC(y, m, day, now.getUTCHours(), now.getUTCMinutes(), now.getUTCSeconds()) / 1000) - 600;
  return Math.min(want, limit);
}

/** The day Stripe will next charge this customer's autopay, read from Stripe (null if it can't be read). */
export async function nextAutopayCharge(c: Customer): Promise<string | null> {
  if (!autopayOn(c)) return null;
  try {
    const sub = await stripe(`subscriptions/${c.stripe_subscription_id}`);
    const end = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end ?? sub.billing_cycle_anchor;
    return typeof end === "number" ? new Date(end * 1000).toLocaleDateString("en-CA", { timeZone: TZ }) : null;
  } catch (e) {
    console.error("Reading the autopay date failed:", e);
    return null;
  }
}

/** The customer's Stripe record, made the first time. Test-mode and live-mode records are kept apart. */
async function stripeCustomer(c: Customer): Promise<string> {
  if (c.stripe_customer_id && c.stripe_mode === mode()) return c.stripe_customer_id;
  const made = await stripe("customers", { name: c.name, email: c.email || undefined, phone: c.phone || undefined, "metadata[client_id]": c.id, "address[line1]": c.address.slice(0, 200) }, { idem: `cust-${mode()}-${c.id}-${c.stripe_customer_id ?? "new"}` });
  const sql = await db();
  await sql`update clients set stripe_customer_id = ${made.id}, stripe_mode = ${mode()}, stripe_subscription_id = null where id = ${c.id}`;
  return made.id as string;
}

/** True when autopay is on in the Stripe mode we're running in. */
export const autopayOn = (c: Customer) => !!c.stripe_subscription_id && c.stripe_mode === mode();

export async function monthPaid(clientId: number, month: string): Promise<{ paid_on: string; method: string | null; amount: number } | null> {
  const sql = await db();
  const [p] = await sql<{ paid_on: string; method: string | null; amount: number }[]>`select paid_on::text, method, amount::float from payments where client_id = ${clientId} and for_month = ${month} order by paid_on desc, id desc limit 1`;
  return p ?? null;
}

/**
 * Sends the customer to Stripe's checkout page. `autopay` saves the card and bills again a month later, then monthly.
 * If this month's bill is unpaid it is charged now either way.
 */
export async function checkoutUrl(c: Customer, autopay: boolean): Promise<string> {
  if (await stopped("payments")) throw new Error("Card payments are stopped by an owner.");
  const customer = await stripeCustomer(c);
  const month = todayISO().slice(0, 7);
  const paidRow = await monthPaid(c.id, month);
  const owes = !paidRow;
  const cents = Math.round(c.price * 100);
  const base: Params = {
    customer,
    "payment_method_types[0]": "card",
    success_url: `${appUrl()}/my/paid?s={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl()}/my`,
    "metadata[client_id]": c.id,
    "metadata[autopay]": autopay ? "1" : "0",
    "line_items[0][quantity]": 1,
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": cents,
  };
  if (owes) {
    const s = await stripe("checkout/sessions", {
      ...base,
      mode: "payment",
      "metadata[for_month]": month,
      "line_items[0][price_data][product_data][name]": `${BRAND}: ${monthLabel(month)}`,
      "payment_intent_data[description]": `${BRAND} ${monthLabel(month)} · ${c.name}`,
      "payment_intent_data[metadata][client_id]": c.id,
      ...(autopay ? { "payment_intent_data[setup_future_usage]": "off_session", "custom_text[submit][message]": `Autopay: your card is charged $${c.price.toFixed(2)} again on ${prettyDay(renewDate(todayISO()))}, then the same day each month. Turn it off any time in your account.` } : {}),
    });
    return s.url as string;
  }
  if (!autopay) throw new Error("This month is already paid.");
  const s = await stripe("checkout/sessions", {
    ...base,
    mode: "subscription",
    "line_items[0][price_data][product_data][name]": `${BRAND}: monthly can service`,
    "line_items[0][price_data][recurring][interval]": "month",
    "subscription_data[billing_cycle_anchor]": renewAnchor(paidRow!.paid_on),
    "subscription_data[proration_behavior]": "none",
    "subscription_data[metadata][client_id]": c.id,
  });
  return s.url as string;
}

async function productId(): Promise<string> {
  const sql = await db();
  const key = `stripe_product_${mode()}`;
  const [r] = await sql<{ value: string }[]>`select value from settings where key = ${key}`;
  if (r) return r.value;
  const p = await stripe("products", { name: `${BRAND}: monthly can service` }, { idem: `product-${mode()}` });
  await sql`insert into settings (key, value) values (${key}, ${p.id}) on conflict (key) do update set value = excluded.value`;
  return p.id as string;
}

/** The business-time-zone day of a Stripe time (seconds). A message handled late still gets the day the card was charged. */
export const stripeDay = (unix: unknown) => (typeof unix === "number" && unix > 0 ? new Date(unix * 1000).toLocaleDateString("en-CA", { timeZone: TZ }) : todayISO());

async function recordPayment(clientId: number, amount: number, month: string, ref: string, note: string, paidOn: string = todayISO()) {
  const sql = await db();
  await sql`insert into payments (client_id, amount, paid_on, method, note, for_month, stripe_ref)
    values (${clientId}, ${amount}, ${paidOn}, 'Card', ${note}, ${month}, ${ref}) on conflict (stripe_ref) where stripe_ref is not null do nothing`;
}

/** A finished checkout: record the payment and, if they asked for autopay, start monthly billing a month from now. Safe to run twice. */
export async function handleSession(s: Obj): Promise<number | null> {
  const clientId = Number(s?.metadata?.client_id);
  if (!clientId) return null;
  const c = await customerById(clientId);
  if (!c || (c.stripe_customer_id && s.customer && c.stripe_customer_id !== s.customer)) return null;
  const sql = await db();
  if (s.mode === "payment" && s.payment_status === "paid") {
    const month = /^\d{4}-\d{2}$/.test(s.metadata?.for_month || "") ? (s.metadata.for_month as string) : todayISO().slice(0, 7);
    const pi = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id;
    const paidOn = stripeDay(s.created);
    await recordPayment(clientId, (s.amount_total ?? 0) / 100, month, pi || s.id, s.metadata?.autopay === "1" ? "Paid online, autopay set up" : "Paid online", paidOn);
    if (s.metadata?.autopay === "1" && !autopayOn(c) && pi && (await stopped("payments"))) {
      // The payment itself is recorded. Autopay is not started while payments are stopped; owners see it in Settings.
      await recordFailure({ kind: "autopay", clientId, what: `${c.name} paid and asked for autopay while card payments were stopped, so autopay was not started.` });
    } else if (s.metadata?.autopay === "1" && !autopayOn(c) && pi) {
      const intent = await stripe(`payment_intents/${pi}`);
      const pm = typeof intent.payment_method === "string" ? intent.payment_method : intent.payment_method?.id;
      if (pm) {
        const sub = await stripe("subscriptions", {
          customer: s.customer,
          default_payment_method: pm,
          "items[0][price_data][currency]": "usd",
          "items[0][price_data][product]": await productId(),
          "items[0][price_data][unit_amount]": Math.round(c.price * 100),
          "items[0][price_data][recurring][interval]": "month",
          billing_cycle_anchor: renewAnchor(paidOn, typeof s.created === "number" ? s.created * 1000 : Date.now()),
          proration_behavior: "none",
          off_session: "true",
          "metadata[client_id]": clientId,
        }, { idem: `sub-${s.id}` });
        await sql`update clients set stripe_subscription_id = ${sub.id} where id = ${clientId}`;
      }
    }
  } else if (s.mode === "subscription" && s.subscription && s.status === "complete") {
    await sql`update clients set stripe_subscription_id = ${typeof s.subscription === "string" ? s.subscription : s.subscription.id} where id = ${clientId}`;
  }
  return clientId;
}

/** Turns autopay off: no more monthly charges. */
export async function cancelAutopay(c: Customer) {
  const sql = await db();
  if (c.stripe_subscription_id && c.stripe_mode === mode()) {
    try {
      await stripe(`subscriptions/${c.stripe_subscription_id}`, undefined, { method: "DELETE" });
    } catch (e) {
      if ((e as { code?: string }).code !== "resource_missing") throw e;
    }
  }
  await sql`update clients set stripe_subscription_id = null where id = ${c.id}`;
}

/**
 * The card payments stop switch, for autopay that is already running: pauses (or resumes) collection on every
 * customer's Stripe subscription, so nobody is charged while payments are stopped. A paused month is not
 * charged later; billing simply starts again at the customer's next renewal after payments are restarted.
 * One that Stripe refuses is recorded for the owners, and the rest still go through.
 */
export async function pauseAllAutopay(pause: boolean): Promise<{ done: number; failed: number }> {
  if (!stripeOn()) return { done: 0, failed: 0 };
  const sql = await db();
  const subs = await sql<{ id: number; name: string; sub: string }[]>`select id, name, stripe_subscription_id as sub from clients where stripe_subscription_id is not null and stripe_mode = ${mode()}`;
  let done = 0, failed = 0;
  for (let i = 0; i < subs.length; i += 5) {
    await Promise.all(subs.slice(i, i + 5).map(async (c) => {
      try {
        // An empty pause_collection takes the pause off again.
        await stripe(`subscriptions/${c.sub}`, pause ? { "pause_collection[behavior]": "void" } : { pause_collection: "" });
        done++;
      } catch (e) {
        if ((e as { code?: string }).code === "resource_missing") { await sql`update clients set stripe_subscription_id = null where id = ${c.id}`; return; }
        failed++;
        await recordFailure({ kind: "autopay", clientId: c.id, what: pause ? `${c.name}'s autopay could not be paused while card payments are stopped. Pause it in Stripe or they will still be charged.` : `${c.name}'s autopay could not be started again. Resume it in Stripe or they won't be charged.`, error: e });
      }
    }));
  }
  return { done, failed };
}

/** Checks Stripe's signature on a webhook body. */
export function verifyWebhook(body: string, header: string | null): Obj | null {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !header) return null;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = parts.find((p) => p[0] === "t")?.[1];
  const sigs = parts.filter((p) => p[0] === "v1").map((p) => p[1]);
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return null;
  const want = Buffer.from(createHmac("sha256", secret).update(`${t}.${body}`).digest("hex"));
  if (!sigs.some((s) => { const b = Buffer.from(s || ""); return b.length === want.length && timingSafeEqual(b, want); })) return null;
  try { return JSON.parse(body) as Obj; } catch { return null; }
}

async function clientByStripeCustomer(id: unknown): Promise<Customer | null> {
  if (typeof id !== "string") return null;
  const sql = await db();
  const [r] = await sql<{ id: number }[]>`select id from clients where stripe_customer_id = ${id}`;
  return r ? customerById(r.id) : null;
}

export async function handleEvent(ev: Obj): Promise<void> {
  const o = ev?.data?.object as Obj | undefined;
  if (!o) return;
  const sql = await db();
  switch (ev.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await handleSession(o);
      break;
    case "invoice.paid": {
      // Autopay's monthly charge. The bill it covers is the month the invoice was made in.
      const c = await clientByStripeCustomer(o.customer);
      if (!c || !(o.amount_paid > 0)) break;
      const month = new Date(o.created * 1000).toLocaleDateString("en-CA", { timeZone: TZ }).slice(0, 7);
      await recordPayment(c.id, o.amount_paid / 100, month, o.id, "Autopay", stripeDay(o.status_transitions?.paid_at ?? o.created));
      break;
    }
    case "invoice.payment_failed": {
      const c = await clientByStripeCustomer(o.customer);
      if (!c?.email || (o.attempt_count ?? 1) > 1) break;
      const mail = emailHtml({
        heading: "Your card didn't go through",
        lines: [`We tried to charge $${((o.amount_due ?? 0) / 100).toFixed(2)} for this month's can service and the card was declined.`, "We'll try again in a few days. You can also pay now, or switch cards by turning autopay off and on again."],
        button: { label: "Pay now", url: `${appUrl()}/my` },
        footer: BRAND,
      });
      await sendEmail({ to: c.email, subject: `${BRAND}: your card didn't go through`, ...mail, clientId: c.id, what: `Card-declined email to ${c.name} didn't send` });
      break;
    }
    case "customer.subscription.deleted":
      await sql`update clients set stripe_subscription_id = null where stripe_subscription_id = ${o.id}`;
      break;
    case "charge.refunded": {
      // Fully refunded: the month is unpaid again.
      if (!o.refunded) break;
      const refs = [o.payment_intent, o.invoice].filter((x): x is string => typeof x === "string");
      const gone = refs.length ? await sql`delete from payments where stripe_ref in ${sql(refs)} returning id` : [];
      if (!gone.length) {
        // An autopay charge is recorded under its invoice, which newer Stripe versions no longer name on the charge.
        const c = await clientByStripeCustomer(o.customer);
        const month = new Date((o.created ?? 0) * 1000).toLocaleDateString("en-CA", { timeZone: TZ }).slice(0, 7);
        if (c) await sql`delete from payments where client_id = ${c.id} and for_month = ${month} and stripe_ref like 'in_%'`;
      }
      break;
    }
  }
}
