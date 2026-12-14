import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { handleEvent, handleSession } from "@/lib/stripe";
import { setSwitch } from "@/lib/switches";
import { openFailures } from "@/lib/failures";
import { periodPay } from "@/lib/payouts";
import { addCustomer, addUser, fakeFetch, wipe } from "./helpers";

// "Now" is fixed just after the test payments were made (9:00 PM on December 14 in Phoenix).
beforeEach(async () => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-15T04:00:00Z")); await wipe(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const payments = async () => (await db())<{ client_id: number; amount: number; paid_on: string; method: string; for_month: string; note: string }[]>`select client_id, amount::float, paid_on::text, method, for_month, note from payments order by id`;
const created = Date.UTC(2026, 11, 15, 3, 30) / 1000; // still December 14 in Phoenix

/** Stripe's answers for starting autopay after a one-time payment. */
const stripeAnswers = () => fakeFetch((url) => {
  if (url.includes("/payment_intents/")) return { json: { id: "pi_1", payment_method: "pm_1" } };
  if (url.endsWith("/products")) return { json: { id: "prod_1" } };
  if (url.endsWith("/subscriptions")) return { json: { id: "sub_1" } };
  return { status: 404, json: { error: { message: `unexpected call to ${url}` } } };
});

describe("a card payment at checkout", () => {
  const session = (clientId: number, over: Record<string, unknown> = {}) => ({ id: "cs_test_1", mode: "payment", payment_status: "paid", amount_total: 3000, payment_intent: "pi_1", customer: "cus_1", created, metadata: { client_id: String(clientId), for_month: "2026-12" }, ...over });

  it("is recorded once, however many times Stripe tells us", async () => {
    const id = await addCustomer();
    expect(await handleSession(session(id))).toBe(id);
    await handleSession(session(id));
    await handleEvent({ type: "checkout.session.completed", data: { object: session(id) } });
    expect(await payments()).toEqual([{ client_id: id, amount: 30, paid_on: "2026-12-14", method: "Card", for_month: "2026-12", note: "Paid online" }]);
  });

  it("starts autopay from the saved card when the customer asked for it", async () => {
    const id = await addCustomer({ stripe_customer_id: "cus_1" });
    const calls = stripeAnswers();
    await handleSession(session(id, { metadata: { client_id: String(id), for_month: "2026-12", autopay: "1" } }));
    const [c] = await (await db())<{ stripe_subscription_id: string }[]>`select stripe_subscription_id from clients where id = ${id}`;
    expect(c.stripe_subscription_id).toBe("sub_1");
    const sub = calls.find((x) => x.url.endsWith("/subscriptions"))!;
    const body = new URLSearchParams(String(sub.init?.body));
    expect(body.get("items[0][price_data][unit_amount]")).toBe("3000");
    expect(body.get("proration_behavior")).toBe("none");
    // Stripe refuses a first renewal more than a month after the payment.
    expect(Number(body.get("billing_cycle_anchor"))).toBeLessThanOrEqual(Date.UTC(2027, 0, 15, 3, 30) / 1000);
    expect(Number(body.get("billing_cycle_anchor"))).toBeGreaterThan(created);
  });

  it("sends Stripe the same renewal time on a retry", async () => {
    const id = await addCustomer({ stripe_customer_id: "cus_1" });
    const s = session(id, { metadata: { client_id: String(id), for_month: "2026-12", autopay: "1" } });
    const anchors: (string | null)[] = [];
    for (let i = 0; i < 2; i++) {
      const calls = stripeAnswers();
      await handleSession(s);
      anchors.push(new URLSearchParams(String(calls.find((x) => x.url.endsWith("/subscriptions"))!.init?.body)).get("billing_cycle_anchor"));
      await (await db())`update clients set stripe_subscription_id = null where id = ${id}`;
      vi.setSystemTime(new Date("2026-12-15T04:07:00Z")); // Stripe retries a few minutes later
    }
    expect(anchors[0]).toBe(anchors[1]);
  });

  it("records the payment but does not start autopay while card payments are stopped, and tells the owners", async () => {
    const id = await addCustomer({ stripe_customer_id: "cus_1" });
    await setSwitch("payments", true, "test");
    const calls = stripeAnswers();
    await handleSession(session(id, { metadata: { client_id: String(id), for_month: "2026-12", autopay: "1" } }));
    expect(await payments()).toHaveLength(1);
    expect(calls.filter((x) => x.url.includes("api.stripe.com"))).toHaveLength(0);
    const failed = await openFailures();
    expect(failed.map((f) => f.kind)).toEqual(["autopay"]);
    expect(failed[0].client_id).toBe(id);
  });

  it("ignores a checkout that belongs to a different Stripe customer or to nobody", async () => {
    const id = await addCustomer({ stripe_customer_id: "cus_real" });
    expect(await handleSession(session(id, { customer: "cus_other" }))).toBeNull();
    expect(await handleSession(session(999999))).toBeNull();
    expect(await handleSession({ id: "cs_x", metadata: {} })).toBeNull();
    expect(await payments()).toHaveLength(0);
  });

  it("an unpaid checkout records nothing", async () => {
    const id = await addCustomer();
    await handleSession(session(id, { payment_status: "unpaid" }));
    expect(await payments()).toHaveLength(0);
  });
});

describe("autopay's monthly charge", () => {
  const invoice = (over: Record<string, unknown> = {}) => ({ type: "invoice.paid", data: { object: { id: "in_1", customer: "cus_1", amount_paid: 3000, created, status_transitions: { paid_at: created }, ...over } } });

  it("is recorded once and dated by the day the card was charged", async () => {
    const id = await addCustomer({ stripe_customer_id: "cus_1" });
    await handleEvent(invoice());
    await handleEvent(invoice());
    expect(await payments()).toEqual([{ client_id: id, amount: 30, paid_on: "2026-12-14", method: "Card", for_month: "2026-12", note: "Autopay" }]);
  });

  it("a $0 invoice or an unknown customer records nothing", async () => {
    await addCustomer({ stripe_customer_id: "cus_1" });
    await handleEvent(invoice({ amount_paid: 0 }));
    await handleEvent(invoice({ id: "in_2", customer: "cus_nobody" }));
    expect(await payments()).toHaveLength(0);
  });

  it("a full refund makes the month unpaid again; a partial one doesn't", async () => {
    await addCustomer({ stripe_customer_id: "cus_1" });
    await handleEvent(invoice());
    await handleEvent({ type: "charge.refunded", data: { object: { refunded: false, customer: "cus_1", created } } });
    expect(await payments()).toHaveLength(1);
    await handleEvent({ type: "charge.refunded", data: { object: { refunded: true, customer: "cus_1", created } } });
    expect(await payments()).toHaveLength(0);
  });

  it("autopay ending in Stripe turns it off here", async () => {
    const id = await addCustomer({ stripe_customer_id: "cus_1", stripe_subscription_id: "sub_9" });
    await handleEvent({ type: "customer.subscription.deleted", data: { object: { id: "sub_9" } } });
    const [c] = await (await db())<{ s: string | null }[]>`select stripe_subscription_id as s from clients where id = ${id}`;
    expect(c.s).toBeNull();
  });

  it("an event with nothing in it is ignored", async () => {
    await handleEvent({ type: "invoice.paid" });
    await handleEvent({});
  });
});

describe("door knocker pay for a payday", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-25T19:00:00Z")); });

  it("pays the first-month amount for a first payment and the monthly amount after, only for customers still here", async () => {
    const k = await addUser("knocker", "grant", { knock_first: 10, royalty_monthly: 5 });
    const sql = await db();
    const fresh = await addCustomer({ signed_by: k, start_date: "2026-12-12" });
    const old = await addCustomer({ signed_by: k, start_date: "2026-11-01" });
    const gone = await addCustomer({ signed_by: k, start_date: "2026-12-12", status: "cancelled", ended_on: "2026-12-15" });
    const unpaid = await addCustomer({ signed_by: k, start_date: "2026-12-13" });
    await sql`insert into payments (client_id, amount, paid_on, method, for_month) values
      (${fresh}, 30, '2026-12-12', 'Card', '2026-12'), (${old}, 30, '2026-11-01', 'Card', '2026-11'), (${old}, 30, '2026-12-11', 'Card', '2026-12'), (${gone}, 30, '2026-12-12', 'Card', '2026-12')`;
    const pay = await periodPay("2026-12-20"); // covers Dec 10 to Dec 19
    const line = pay.kn.find((x) => x.k.id === k)!;
    expect(line.firsts.map((c) => c.address)).toHaveLength(1);
    expect(line.staying).toHaveLength(1);
    expect(line.waiting.map((c) => c.id)).toEqual([`c${unpaid}`]);
    expect(line.earned).toBe(15);
    expect(pay.owed).toBe(15);
    expect(pay.unpaid).toEqual([{ id: k, name: "grant", kind: "royalty", owed: 15 }]);
  });

  it("once the knocker is paid for a period, nothing more is owed and the amount is frozen", async () => {
    const k = await addUser("knocker", "grant", { knock_first: 10, royalty_monthly: 5 });
    const sql = await db();
    const c = await addCustomer({ signed_by: k, start_date: "2026-12-12" });
    await sql`insert into payments (client_id, amount, paid_on, method, for_month) values (${c}, 30, '2026-12-12', 'Card', '2026-12')`;
    await sql`insert into payouts (user_id, amount, paid_on, kind, period_from, earned) values (${k}, 10, '2026-12-20', 'royalty', '2026-12-10', 10)`;
    // A late change to their plan must not reopen a period that was already paid.
    await sql`update users set knock_first = 50 where id = ${k}`;
    const pay = await periodPay("2026-12-20");
    const line = pay.kn.find((x) => x.k.id === k)!;
    expect(line).toMatchObject({ earned: 10, paid: 10, frozen: true });
    expect(pay.owed).toBe(0);
  });

  it("a payday with nobody to pay owes nothing", async () => {
    const pay = await periodPay("2026-12-20");
    expect(pay).toMatchObject({ owed: 0, toPay: 0, unpaid: [] });
  });
});
