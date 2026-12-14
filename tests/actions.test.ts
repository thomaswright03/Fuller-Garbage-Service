import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The staff actions themselves (sign-up, the crew's tap, a payment by hand, cancelling), run for real against
 * the test database. Only the pieces that need a browser request are stood in for: who is signed in, the PIN
 * state, redirects, and work queued for after the response.
 */
const state = vi.hoisted(() => ({ me: null as null | { id: number; role: string; name: string }, unlocked: true, later: [] as (() => unknown)[] }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw Object.assign(new Error(`REDIRECT ${to}`), { to }); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("next/server", () => ({ after: (fn: () => unknown) => { state.later.push(fn); } }));
vi.mock("@/lib/auth", () => {
  const need = async (role?: string) => { if (!state.me || (role && state.me.role !== role)) throw new Error("not allowed"); return state.me; };
  return { currentUser: async () => state.me, requireUser: () => need(), requireKnocking: () => need(), requireOwner: () => need("owner"), isOwnerSide: async () => true, portalPaths: async () => ({ login: "/login", home: "/" }), startSession: async () => {}, endSession: async () => {} };
});
vi.mock("@/lib/pin", () => ({ PIN_NEEDED: "Enter the owner PIN first.", editUnlocked: async () => state.unlocked, ownerControlsOpen: async () => state.unlocked, unlockWithPin: async () => ({ ok: true }) }));

import { db } from "@/lib/db";
import { cancelClient, deleteClient, deleteExpense, deletePayment, eraseClient, eraseDeleted, removePayout, restoreClient, restoreDeleted, resendSignupLink, flipSwitch, markStop, ownerStopAutopay, recordPayment, retryFailure, saveLead, undoStop } from "@/app/actions";
import { payroll } from "@/lib/pay";
import { leaderboard } from "@/lib/knocking";
import { stopped } from "@/lib/switches";
import { openFailures, recordFailure } from "@/lib/failures";
import { missedNotices } from "@/lib/customer";
import { todayISO } from "@/lib/util";
import { binItems } from "@/lib/bin";
import { clientsForUsername } from "@/lib/customer";
import { addCustomer, addUser, fakeFetch, wipe } from "./helpers";

const PHOTO = "data:image/jpeg;base64,AAAA";
const form = (o: Record<string, string | number>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, String(v)); return f; };
const as = async (role: "owner" | "knocker" | "employee", name: string) => { const id = await addUser(role, name); state.me = { id, role, name }; return id; };
/** Runs an action that ends in a redirect and returns where it went. */
const went = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as { to?: string }).to ?? Promise.reject(e); } };
const clients = async () => (await db())<{ id: number; name: string; monthly_price: number; signed_by: number; lead_id: number; status: string; sub: string | null }[]>`select id, name, monthly_price::float, signed_by, lead_id, status, stripe_subscription_id as sub from clients order by id`;

beforeEach(async () => { await wipe(); state.me = null; state.unlocked = true; state.later = []; });
afterEach(() => vi.unstubAllGlobals());

/** The knock form as it is sent now: separate first and last name boxes. */
const signupForm = (over: Record<string, string | number> = {}) => form({ status: "client", address: "5240 E Lafayette Blvd, Phoenix, AZ 85018", lat: 33.4959, lng: -111.9694, first_name: "Pat", last_name: "Example", phone: "(602) 555-0100", garbage_day: "Wednesday", cans_photo: PHOTO, ...over });

describe("signing a customer up at the door", () => {
  it("joins the first and last name boxes into one name, and needs both", async () => {
    await as("knocker", "kim");
    fakeFetch(() => ({ json: {} }));
    expect((await saveLead(undefined, signupForm({ last_name: "" })))?.error).toMatch(/first and last/);
    expect((await saveLead(undefined, signupForm({ first_name: " " })))?.error).toMatch(/name/);
    expect(await clients()).toHaveLength(0);
    expect(await went(saveLead(undefined, signupForm({ first_name: " Pat ", last_name: "Van  Dyke" })))).toMatch(/^\/clients\/\d+\/waiting$/);
    expect((await clients())[0].name).toBe("Pat Van Dyke");
  });

  const signup = (over: Record<string, string | number> = {}) => form({ status: "client", address: "5240 E Lafayette Blvd, Phoenix, AZ 85018", lat: 33.4959, lng: -111.9694, name: "Pat Example", phone: "(602) 555-0100", garbage_day: "Wednesday", cans_photo: PHOTO, ...over });

  it("makes the door record and the customer together, at the price in Settings, credited to the knocker", async () => {
    const k = await as("knocker", "grant");
    await (await db())`insert into settings (key, value) values ('monthly_price', '35')`;
    expect(await went(saveLead(undefined, signup()))).toMatch(/^\/clients\/\d+\/waiting$/);
    const [c, ...rest] = await clients();
    expect(rest).toHaveLength(0);
    expect(c).toMatchObject({ name: "Pat Example", monthly_price: 35, signed_by: k, status: "active" });
    const [lead] = await (await db())<{ id: number; client_id: number; status: string; knocked_by: number }[]>`select id, client_id, status, knocked_by from leads`;
    expect(lead).toMatchObject({ id: c.lead_id, client_id: c.id, status: "client", knocked_by: k });
    // The welcome email and text are queued for after the response, never sent inline.
    expect(state.later).toHaveLength(1);
  });

  it("refuses the same house twice, however the address is typed", async () => {
    await as("knocker", "grant");
    await went(saveLead(undefined, signup()));
    const again = await saveLead(undefined, signup({ address: "5240 e. lafayette blvd", name: "Someone Else", lat: 33.5, lng: -111.9 }));
    expect(again?.error).toMatch(/already a customer \(Pat Example, signed by grant\)/);
    expect(await clients()).toHaveLength(1);
  });

  it("two people signing the same house at the same moment make one customer", async () => {
    await as("knocker", "grant");
    const both = await Promise.all([went(saveLead(undefined, signup())).catch((e) => e), went(saveLead(undefined, signup({ name: "Second Try" }))).catch((e) => e)]);
    expect(await clients()).toHaveLength(1);
    expect(both.filter((x) => typeof x === "string")).toHaveLength(1);
  });

  it("asks for what is missing and saves nothing", async () => {
    await as("knocker", "grant");
    expect((await saveLead(undefined, signup({ name: "" })))?.error).toMatch(/name/);
    expect((await saveLead(undefined, signup({ phone: "" })))?.error).toMatch(/phone/);
    expect((await saveLead(undefined, signup({ cans_photo: "" })))?.error).toMatch(/picture/);
    expect((await saveLead(undefined, signup({ cans_photo: "not-a-photo" })))?.error).toMatch(/photo/);
    expect((await saveLead(undefined, signup({ email: "pat@" })))?.error).toMatch(/email/);
    expect((await saveLead(undefined, signup({ address: "" })))?.error).toMatch(/address/);
    expect(await clients()).toHaveLength(0);
    expect(await (await db())`select 1 from leads`).toHaveLength(0);
  });

  it("a door that isn't a sign-up is just logged", async () => {
    await as("knocker", "grant");
    const r = await saveLead(undefined, form({ status: "not_home", lat: 33.4959, lng: -111.9694 }));
    expect(r?.ok).toMatch(/Saved/);
    expect(await clients()).toHaveLength(0);
  });
});

describe("the crew's done tap", () => {
  const today = todayISO();
  const route = async () => {
    const sql = await db();
    const crew = await as("employee", "ava");
    const [z] = await sql<{ id: number }[]>`insert into zones (name, color, polygon) values ('Zone 1', '#16a34a', '[]') returning id`;
    await sql`insert into employee_zones (user_id, zone_id) values (${crew}, ${z.id})`;
    const mine = await addCustomer({ zone_id: z.id, cans: 2 });
    const notMine = await addCustomer({});
    return { crew, mine, notMine, zone: z.id };
  };
  const stops = async () => (await db())<{ client_id: number; status: string; cans: number; user_id: number; skip_reason: string | null; has_photo: boolean }[]>`select client_id, status, cans, user_id, skip_reason, (photo is not null) as has_photo from services order by client_id`;

  it("records who did it, with the photo, once, however many times it is tapped", async () => {
    const { crew, mine } = await route();
    expect(await markStop(mine, today, "out", "done", null, null, PHOTO)).toMatchObject({ ok: true });
    await markStop(mine, today, "out", "done");
    expect(await stops()).toEqual([{ client_id: mine, status: "done", cans: 2, user_id: crew, skip_reason: null, has_photo: true }]);
  });

  it("only works for a stop on that person's route, and only for today or yesterday", async () => {
    const { mine, notMine } = await route();
    expect((await markStop(notMine, today, "out", "done")).error).toMatch(/isn't on your route/);
    expect((await markStop(mine, "2026-01-01", "out", "done")).error).toMatch(/isn't on your route/);
    expect((await markStop(mine, "tomorrow", "out", "done")).error).toBeTruthy();
    state.me = null;
    expect((await markStop(mine, today, "out", "done")).error).toMatch(/signed out/);
    expect(await stops()).toHaveLength(0);
  });

  it("a skip needs a reason, and a locked gate needs a photo", async () => {
    const { mine } = await route();
    expect((await markStop(mine, today, "out", "skipped", "Other", "")).error).toMatch(/short note/);
    expect((await markStop(mine, today, "out", "skipped", "Gate locked")).error).toMatch(/picture/);
    expect(await markStop(mine, today, "out", "skipped", "Gate locked", null, PHOTO)).toMatchObject({ ok: true });
    expect((await stops())[0]).toMatchObject({ status: "skipped", skip_reason: "Gate locked", has_photo: true });
  });

  it("undo takes it back, but not someone else's", async () => {
    const { mine } = await route();
    await markStop(mine, today, "out", "done");
    const other = await addUser("employee", "ben");
    await (await db())`insert into employee_zones (user_id, zone_id) select ${other}, zone_id from clients where id = ${mine}`;
    state.me = { id: other, role: "employee", name: "ben" };
    await undoStop(mine, today, "out");
    expect(await stops()).toHaveLength(1);
    await as("owner", "thomas");
    await undoStop(mine, today, "out");
    expect(await stops()).toHaveLength(0);
  });

  it("an update email that never went out is found again", async () => {
    const { mine } = await route();
    await markStop(mine, today, "out", "done");
    expect(await missedNotices()).toHaveLength(0); // still inside the Undo window
    await (await db())`update services set created_at = now() - interval '10 minutes'`;
    expect(await missedNotices()).toEqual([{ client_id: mine, date: today, kind: "out" }]);
    await (await db())`insert into customer_notices (client_id, service_date, kind, status) values (${mine}, ${today}, 'out', 'done')`;
    expect(await missedNotices()).toHaveLength(0);
  });
});

describe("crew pay per zone run", () => {
  const today = todayISO();
  /** A zone of ten paid-up houses, with `done` of them checked off by one crew member. */
  const run = async (done: number) => {
    const sql = await db();
    await wipe();
    const crew = await addUser("employee", "ava");
    const [z] = await sql<{ id: number }[]>`insert into zones (name, color, polygon) values ('Zone 1', '#16a34a', '[]') returning id`;
    for (let i = 0; i < 10; i++) {
      const c = await addCustomer({ zone_id: z.id, start_date: "2026-01-01" });
      await sql`insert into payments (client_id, amount, paid_on, method, for_month) values (${c}, 30, current_date - 2, 'Card', to_char(current_date, 'YYYY-MM'))`;
      if (i < done) await sql`insert into services (client_id, user_id, service_date, kind, status) values (${c}, ${crew}, ${today}, 'out', 'done')`;
    }
    return (await payroll(today, today, crew))[0];
  };

  it("pays $20 for a run once 80% of the zone is handled, and nothing below that", async () => {
    expect(await run(8)).toMatchObject({ runs: 1, earned: 20 });
    expect(await run(10)).toMatchObject({ runs: 1, earned: 20 });
    const short = await run(7);
    expect(short).toMatchObject({ runs: 0, earned: 0 });
    expect(short.runList[0]).toMatchObject({ handled: 7, size: 10, counted: false });
    expect(await run(0)).toMatchObject({ runs: 0, earned: 0 });
  });
});

describe("a payment recorded by hand", () => {
  it("is saved once even when the button is tapped twice", async () => {
    await as("owner", "thomas");
    const c = await addCustomer();
    const f = () => form({ client_id: c, amount: "$30.00", method: "Venmo", paid_on: "2026-12-14" });
    await recordPayment(f());
    await recordPayment(f());
    const rows = await (await db())<{ amount: number; for_month: string; method: string }[]>`select amount::float, for_month, method from payments`;
    expect(rows).toEqual([{ amount: 30, for_month: "2026-12", method: "Venmo" }]);
  });
  it("only an owner can record one, and an empty amount records nothing", async () => {
    const c = await addCustomer();
    await as("knocker", "grant");
    await expect(recordPayment(form({ client_id: c, amount: 30 }))).rejects.toThrow();
    await as("owner", "thomas");
    await recordPayment(form({ client_id: c, amount: "" }));
    expect(await (await db())`select 1 from payments`).toHaveLength(0);
  });
});

describe("autopay stops when a customer leaves", () => {
  const onAutopay = () => addCustomer({ stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1", stripe_mode: "test" });

  it("cancelling a customer cancels their autopay in Stripe", async () => {
    await as("owner", "thomas");
    const c = await onAutopay();
    const calls = fakeFetch(() => ({ json: { id: "sub_1", status: "canceled" } }));
    await cancelClient(form({ id: c }));
    expect(calls.map((x) => `${x.init?.method} ${x.url}`)).toEqual(["DELETE https://api.stripe.com/v1/subscriptions/sub_1"]);
    expect((await clients())[0]).toMatchObject({ status: "cancelled", sub: null });
  });

  it("if Stripe refuses, the customer is still cancelled here and the owners are told to cancel it in Stripe", async () => {
    await as("owner", "thomas");
    const c = await onAutopay();
    fakeFetch((url) => (url.includes("stripe.com") ? { status: 500, json: { error: { message: "Stripe is down" } } } : { json: {} }));
    await cancelClient(form({ id: c }));
    expect((await clients())[0]).toMatchObject({ status: "cancelled", sub: "sub_1" });
    const [f] = await openFailures();
    expect(f).toMatchObject({ kind: "autopay", client_id: c });
    expect(f.what).toMatch(/Cancel their subscription in Stripe/);
  });

  it("a customer is not deleted while their card would keep being charged", async () => {
    await as("owner", "thomas");
    const c = await onAutopay();
    fakeFetch((url) => (url.includes("stripe.com") ? { status: 500, json: { error: { message: "Stripe is down" } } } : { json: {} }));
    expect(await went(deleteClient(form({ id: c })))).toBe(`/owner/customers/${c}?autopay_stuck=1`);
    expect(await clients()).toHaveLength(1);
    fakeFetch(() => ({ json: { id: "sub_1" } }));
    expect(await went(deleteClient(form({ id: c })))).toBe("/owner/customers");
    // Deleted means hidden with autopay off, not wiped.
    expect((await clients())[0]).toMatchObject({ status: "cancelled", sub: null });
  });

  it("a subscription Stripe no longer has counts as off", async () => {
    await as("owner", "thomas");
    const c = await onAutopay();
    fakeFetch(() => ({ status: 404, json: { error: { code: "resource_missing", message: "No such subscription" } } }));
    await cancelClient(form({ id: c }));
    expect((await clients())[0].sub).toBeNull();
    expect(await openFailures()).toHaveLength(0);
  });

  it("an owner can turn one customer's autopay off without cancelling them, with the PIN", async () => {
    await as("owner", "thomas");
    const c = await onAutopay();
    const calls = fakeFetch(() => ({ json: { id: "sub_1" } }));
    state.unlocked = false;
    expect(await ownerStopAutopay(c)).toEqual({ error: "Enter the owner PIN first." });
    expect(calls).toHaveLength(0);
    state.unlocked = true;
    expect(await ownerStopAutopay(c)).toEqual({ ok: true });
    expect((await clients())[0]).toMatchObject({ status: "active", sub: null });
  });

  it("nothing is cancelled without the PIN, or by someone who isn't an owner", async () => {
    const c = await onAutopay();
    await as("owner", "thomas");
    state.unlocked = false;
    await cancelClient(form({ id: c }));
    await went(deleteClient(form({ id: c })));
    expect((await clients())[0]).toMatchObject({ status: "active", sub: "sub_1" });
    state.unlocked = true;
    await as("knocker", "grant");
    await expect(cancelClient(form({ id: c }))).rejects.toThrow();
  });
});

describe("the card payments stop switch", () => {
  const three = async () => {
    await addCustomer({ name: "A", stripe_subscription_id: "sub_a", stripe_mode: "test" });
    await addCustomer({ name: "B", stripe_subscription_id: "sub_b", stripe_mode: "test" });
    await addCustomer({ name: "No autopay" });
    await addCustomer({ name: "Live-mode leftover", stripe_subscription_id: "sub_live", stripe_mode: "live" });
  };
  const bodyOf = (c: { init?: RequestInit }) => Object.fromEntries(new URLSearchParams(String(c.init?.body)));

  it("stopping pauses every running autopay in Stripe, and starting resumes them", async () => {
    await as("owner", "thomas");
    await three();
    let calls = fakeFetch(() => ({ json: {} }));
    expect(await flipSwitch("payments", true)).toEqual({ ok: true, note: "2 customers' autopay paused in Stripe." });
    expect(await stopped("payments")).toBe(true);
    expect(calls.map((c) => c.url).sort()).toEqual(["https://api.stripe.com/v1/subscriptions/sub_a", "https://api.stripe.com/v1/subscriptions/sub_b"]);
    expect(calls.map(bodyOf)).toEqual([{ "pause_collection[behavior]": "void" }, { "pause_collection[behavior]": "void" }]);

    calls = fakeFetch(() => ({ json: {} }));
    expect(await flipSwitch("payments", false)).toEqual({ ok: true, note: "2 customers' autopay started again in Stripe." });
    expect(await stopped("payments")).toBe(false);
    expect(calls.map(bodyOf)).toEqual([{ pause_collection: "" }, { pause_collection: "" }]);
  });

  it("one that Stripe refuses is listed for the owners, and the rest are still paused", async () => {
    await as("owner", "thomas");
    await three();
    fakeFetch((url) => (url.endsWith("sub_b") ? { status: 500, json: { error: { message: "try later" } } } : { json: {} }));
    const r = await flipSwitch("payments", true);
    expect(r.note).toBe("1 customer's autopay could not be paused. See Needs a look above.");
    expect(await stopped("payments")).toBe(true);
    const failed = (await openFailures()).filter((f) => f.kind === "autopay");
    expect(failed).toHaveLength(1);
    expect(failed[0].what).toMatch(/^B's autopay could not be paused/);
  });

  it("needs the PIN, and the email and text switches don't touch Stripe", async () => {
    await as("owner", "thomas");
    await three();
    const calls = fakeFetch(() => ({ json: {} }));
    state.unlocked = false;
    expect(await flipSwitch("payments", true)).toEqual({ error: "Enter the owner PIN first." });
    expect(await stopped("payments")).toBe(false);
    state.unlocked = true;
    expect(await flipSwitch("emails", true)).toEqual({ ok: true, note: undefined });
    expect(await flipSwitch("nonsense", true)).toEqual({ error: "Something went wrong." });
    expect(calls).toHaveLength(0);
  });
});

describe("the knocker's Send link again button", () => {
  it("only works for their own unpaid customer, a minute apart, three times at most", async () => {
    const sql = await db();
    const k = await as("knocker", "kim");
    const c = await addCustomer({ name: "Pat Example", phone: "6025550100", signed_by: k });
    const calls = fakeFetch(() => ({ json: { sid: "SM1", id: "em_1" } }));
    expect((await resendSignupLink(c)).ok).toMatch(/text/);
    expect((await resendSignupLink(c)).error).toMatch(/minute/);
    for (let i = 0; i < 2; i++) { await sql`update clients set welcome_sent_at = now() - interval '5 minutes' where id = ${c}`; expect((await resendSignupLink(c)).ok).toBeTruthy(); }
    await sql`update clients set welcome_sent_at = now() - interval '5 minutes' where id = ${c}`;
    expect((await resendSignupLink(c)).error).toMatch(/3 times/);
    expect(calls.filter((x) => x.url.includes("twilio")).length).toBe(3);
    await as("knocker", "someone-else");
    expect((await resendSignupLink(c)).error).toMatch(/isn't your customer/);
  });
});

describe("sending a failed sign-up link again", () => {
  it("clears the failure once the link really goes out", async () => {
    await as("owner", "thomas");
    const c = await addCustomer();
    fakeFetch(() => ({ status: 500, text: "down" }));
    await recordFailure({ kind: "email", clientId: c, what: "Welcome email to Pat didn't send" });
    const [f] = await openFailures();
    await retryFailure(form({ id: f.id, client: c }));
    expect((await openFailures()).some((x) => x.id === f.id)).toBe(true);
    fakeFetch(() => ({ json: { id: "ok" } }));
    await retryFailure(form({ id: f.id, client: c }));
    expect((await openFailures()).some((x) => x.id === f.id)).toBe(false);
  });
});

describe("delete hides, and only erase wipes", () => {
  const row = async (id: number) => (await (await db())<{ status: string; deleted: boolean; phone: string | null }[]>`select status, (deleted_at is not null) as deleted, phone from clients where id = ${id}`)[0];

  it("a deleted customer keeps their details, can't sign in, and comes back the way they were", async () => {
    await as("owner", "thomas");
    const c = await addCustomer({ email: "kept@example.com" });
    expect(await clientsForUsername("kept@example.com")).toHaveLength(1);
    await went(deleteClient(form({ id: c })));
    expect(await row(c)).toEqual({ status: "cancelled", deleted: true, phone: "6025550100" });
    expect(await clientsForUsername("kept@example.com")).toHaveLength(0);
    await restoreClient(form({ id: c }));
    expect(await row(c)).toEqual({ status: "active", deleted: false, phone: "6025550100" });
  });

  it("a deleted customer stops counting as a sign-up on the leaderboard, and counts again when brought back", async () => {
    const sql = await db();
    const me = await as("owner", "thomas");
    fakeFetch(() => ({ json: {} }));
    await went(saveLead(undefined, signupForm()));
    const [c] = await clients();
    const board = async () => (await leaderboard("2026-01-01")).find((r) => r.id === me)?.signups ?? 0;
    expect(await board()).toBe(1);
    await went(deleteClient(form({ id: c.id })));
    expect(await board()).toBe(0);
    await restoreClient(form({ id: c.id }));
    expect(await board()).toBe(1);
    await went(deleteClient(form({ id: c.id })));
    await went(eraseClient(form({ id: c.id })));
    expect(await board()).toBe(0);
    expect(await sql`select 1 from leads where status = 'client'`).toHaveLength(0);
  });

  it("brought back as cancelled when the same house was signed up again meanwhile", async () => {
    await as("owner", "thomas");
    const c = await addCustomer({ address: "5240 E Lafayette Blvd, Phoenix, AZ 85018" });
    await went(deleteClient(form({ id: c })));
    await addCustomer({ address: "5240 E. Lafayette Blvd, Phoenix, AZ 85018", name: "New Owner" });
    expect(await went(restoreClient(form({ id: c })))).toBe(`/owner/customers/${c}?twin=1`);
    expect(await row(c)).toMatchObject({ status: "cancelled", deleted: false });
  });

  it("erase for good only works on a customer already deleted, and needs the PIN", async () => {
    await as("owner", "thomas");
    const c = await addCustomer();
    await went(eraseClient(form({ id: c })));
    expect(await row(c)).toBeTruthy();
    await went(deleteClient(form({ id: c })));
    state.unlocked = false;
    await went(eraseClient(form({ id: c })));
    await restoreClient(form({ id: c }));
    expect(await row(c)).toMatchObject({ deleted: true });
    state.unlocked = true;
    expect(await went(eraseClient(form({ id: c })))).toBe("/owner/customers?status=deleted");
    expect(await row(c)).toBeUndefined();
  });

  it("a deleted payment, payout or cost goes to the Deleted list and can be put back exactly", async () => {
    const sql = await db();
    const me = await as("owner", "thomas");
    const c = await addCustomer();
    const [pay] = await sql<{ id: number }[]>`insert into payments (client_id, amount, paid_on, method, for_month) values (${c}, 30, '2026-12-01', 'Venmo', '2026-12') returning id`;
    const [out] = await sql<{ id: number }[]>`insert into payouts (user_id, amount, paid_on, kind) values (${me}, 20, '2026-12-10', 'pay') returning id`;
    const [cost] = await sql<{ id: number }[]>`insert into expenses (name, amount, spent_on) values ('Gas', 12.5, '2026-12-02') returning id`;
    const before = await sql`select * from payments where id = ${pay.id}`;
    await deletePayment(form({ id: pay.id }));
    await removePayout(form({ id: out.id }));
    await deleteExpense(form({ id: cost.id }));
    expect((await sql`select 1 from payments`).length + (await sql`select 1 from payouts`).length + (await sql`select 1 from expenses`).length).toBe(0);
    const bin = await binItems();
    expect(bin.map((b) => b.kind).sort()).toEqual(["expenses", "payments", "payouts"]);
    expect(bin.find((b) => b.kind === "payments")!.label).toContain("$30");
    for (const b of bin.filter((x) => x.kind !== "expenses")) await restoreDeleted(form({ id: b.id }));
    expect(await sql`select * from payments where id = ${pay.id}`).toEqual(before);
    expect(await sql`select 1 from payouts where id = ${out.id}`).toHaveLength(1);
    await eraseDeleted(form({ id: bin.find((b) => b.kind === "expenses")!.id }));
    expect(await binItems()).toHaveLength(0);
    expect(await sql`select 1 from expenses`).toHaveLength(0);
  });

  it("the Deleted list is closed without the PIN", async () => {
    const sql = await db();
    await as("owner", "thomas");
    const [cost] = await sql<{ id: number }[]>`insert into expenses (name, amount, spent_on) values ('Gas', 12.5, '2026-12-02') returning id`;
    await deleteExpense(form({ id: cost.id }));
    const [b] = await binItems();
    state.unlocked = false;
    await restoreDeleted(form({ id: b.id }));
    await eraseDeleted(form({ id: b.id }));
    expect(await binItems()).toHaveLength(1);
  });
});
