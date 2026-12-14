import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { sendEmail, sendSms } from "@/lib/notify";
import { setSwitch, stopped, switches } from "@/lib/switches";
import { autopayMissing, openFailures, recordFailure, resolveFailure } from "@/lib/failures";
import { makeToken, spendToken, tokenClient } from "@/lib/customer";
import { tryPin } from "@/lib/pin";
import { tokenOk } from "@/lib/admin";
import { meter, runChecks } from "@/lib/health";
import { addCustomer, addUser, fakeFetch, wipe } from "./helpers";

beforeEach(wipe);
afterEach(() => { vi.unstubAllGlobals(); for (const k of ["ADMIN_STATUS_TOKEN", "NEON_API_KEY", "NEON_PROJECT_ID", "NEON_PLAN"]) delete process.env[k]; });

const mail = { to: "pat@example.com", subject: "Hello", html: "<p>Hi</p>", text: "Hi" };

describe("stop switches", () => {
  it("everything runs until an owner stops it, and starts again the same way", async () => {
    expect(await switches()).toEqual({ payments: false, emails: false, texts: false });
    await setSwitch("emails", true, "Thomas");
    expect(await stopped("emails")).toBe(true);
    expect(await stopped("texts")).toBe(false);
    await setSwitch("emails", false, "Thomas");
    expect(await stopped("emails")).toBe(false);
  });

  it("a stopped email is not sent at all", async () => {
    const calls = fakeFetch(() => ({ json: { id: "1" } }));
    expect(await sendEmail(mail)).toBe(true);
    await setSwitch("emails", true, "test");
    expect(await sendEmail(mail)).toBe(false);
    expect(calls).toHaveLength(1);
    expect(await openFailures()).toHaveLength(0);
  });

  it("a stopped text is not sent, and an alert to the owners still goes out while emails are stopped", async () => {
    const calls = fakeFetch(() => ({ json: {} }));
    await setSwitch("texts", true, "test");
    await setSwitch("emails", true, "test");
    expect(await sendSms("6025550100", "Hi")).toBe(false);
    expect(calls).toHaveLength(0);
    expect(await sendEmail({ ...mail, internal: true })).toBe(true);
    expect(calls).toHaveLength(1);
  });
});

describe("things that fail are kept where the owners can see them", () => {
  it("an email the provider refuses is recorded against the customer", async () => {
    const id = await addCustomer();
    fakeFetch(() => ({ status: 500, text: "provider is down" }));
    expect(await sendEmail({ ...mail, clientId: id, what: "Welcome email to Pat didn't send" })).toBe(false);
    const [f] = await openFailures();
    expect(f).toMatchObject({ kind: "email", client_id: id, client_name: "Pat Example", what: "Welcome email to Pat didn't send" });
    expect(f.error).toContain("500");
  });

  it("a text that can't be sent is recorded; a number that can't be texted is simply skipped", async () => {
    fakeFetch(() => { throw new Error("network down"); });
    expect(await sendSms("6025550100", "Hi", { what: "Sign-up text to Pat didn't send" })).toBe(false);
    expect(await sendSms("555", "Hi")).toBe(false);
    expect((await openFailures()).map((f) => f.kind)).toEqual(["text"]);
  });

  it("a payment problem emails every owner, at most once per half hour", async () => {
    await addUser("owner", "thomas", { email: "owner@example.com" });
    await addUser("owner", "noemail");
    const calls = fakeFetch(() => ({ json: {} }));
    await recordFailure({ kind: "payment_hook", what: "A Stripe message could not be handled", error: new Error("boom") });
    await recordFailure({ kind: "payment_hook", what: "Another one", error: "boom" });
    const sent = calls.filter((c) => c.url.includes("resend.com"));
    expect(sent).toHaveLength(1);
    expect(JSON.parse(String(sent[0].init?.body)).to).toEqual(["owner@example.com"]);
    expect(await openFailures()).toHaveLength(2);
  });

  it("dismissing takes it off the list", async () => {
    fakeFetch(() => ({ json: {} }));
    await recordFailure({ kind: "text", what: "x" });
    const [f] = await openFailures();
    await resolveFailure(f.id);
    expect(await openFailures()).toHaveLength(0);
  });

  it("lists a customer who paid with autopay ticked but has no autopay running", async () => {
    const sql = await db();
    const broken = await addCustomer({ name: "No Autopay" });
    const fine = await addCustomer({ name: "Has Autopay", stripe_subscription_id: "sub_1" });
    await sql`insert into payments (client_id, amount, method, note, for_month) values (${broken}, 30, 'Card', 'Paid online, autopay set up', '2026-12'), (${fine}, 30, 'Card', 'Paid online, autopay set up', '2026-12')`;
    expect((await autopayMissing()).map((c) => c.name)).toEqual(["No Autopay"]);
  });
});

describe("one-time customer links", () => {
  it("works once, then stops working, along with the customer's other open links", async () => {
    const id = await addCustomer();
    const a = await makeToken(id, "welcome"), b = await makeToken(id, "reset");
    expect(await tokenClient(a)).toEqual({ client_id: id, kind: "welcome" });
    expect(await spendToken(a)).toEqual({ client_id: id, kind: "welcome" });
    expect(await spendToken(a)).toBeNull();
    expect(await tokenClient(b)).toBeNull();
  });
  it("refuses a made-up, changed or expired link", async () => {
    const id = await addCustomer();
    const t = await makeToken(id, "reset");
    expect(await tokenClient(t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(await tokenClient("short")).toBeNull();
    expect(await tokenClient("'; drop table clients; --")).toBeNull();
    await (await db())`update customer_tokens set expires_at = now() - interval '1 minute'`;
    expect(await tokenClient(t)).toBeNull();
  });
});

describe("the owner PIN", () => {
  it("the right PIN works and a wrong one says how many tries are left", async () => {
    expect(await tryPin("pin_tries:t", "4321")).toEqual({ ok: true });
    expect((await tryPin("pin_tries:t", "0000")).error).toBe("Wrong PIN. 4 tries left.");
    expect((await tryPin("pin_tries:t", "")).error).toBe("Wrong PIN. 3 tries left.");
    expect((await tryPin("pin_tries:t", "43210")).error).toBe("Wrong PIN. 2 tries left.");
  });
  it("five wrong tries lock it, even for the right PIN, and only for that key", async () => {
    for (let i = 0; i < 5; i++) await tryPin("pin_tries:t", "1111");
    expect((await tryPin("pin_tries:t", "4321")).error).toMatch(/Too many wrong tries/);
    expect(await tryPin("pin_tries:other", "4321")).toEqual({ ok: true });
  });
  it("with no PIN set, nothing unlocks", async () => {
    const real = process.env.PIN;
    delete process.env.PIN;
    try { expect((await tryPin("pin_tries:t", "")).ok).toBeUndefined(); } finally { process.env.PIN = real; }
  });
});

describe("the status page", () => {
  const allFine = () => fakeFetch((url) => (url.includes("twilio.com") ? { json: { status: "active" } } : { json: {} }));
  const row = (r: Awaited<ReturnType<typeof runChecks>>, name: RegExp) => r.functions.find((f) => name.test(f.name))!;

  it("the status token must match exactly, and is off until one of 16+ characters is set", () => {
    expect(tokenOk("Bearer anything")).toBe(false);
    process.env.ADMIN_STATUS_TOKEN = "short";
    expect(tokenOk("Bearer short")).toBe(false);
    process.env.ADMIN_STATUS_TOKEN = "a-long-enough-token-123";
    expect(tokenOk("Bearer a-long-enough-token-123")).toBe(true);
    expect(tokenOk("Bearer a-long-enough-token-124")).toBe(false);
    expect(tokenOk("a-long-enough-token-123")).toBe(false);
    expect(tokenOk(null)).toBe(false);
  });

  it("has the three groups, a status for every row, and is OK when everything answers", async () => {
    await addUser("owner", "thomas");
    allFine();
    const r = await runChecks();
    expect(r.product).toBe("The Garbage Service");
    expect([...new Set(r.functions.map((f) => f.tier))]).toEqual(["important", "key", "basic"]);
    for (const f of r.functions) {
      expect(["ok", "warning", "down", "unknown"]).toContain(f.status);
      expect(f.last_checked).toBe(r.checked_at);
      if (f.status !== "ok") expect(f.detail).not.toBe("");
    }
    expect(r.overall).toBe("ok");
    expect(row(r, /backup/i).status).toBe("unknown");
    expect(row(r, /Employee pay/).next_expected_run).toMatch(/T16:00:00/);
  });

  it("shows Down when Stripe refuses the key, without taking the other rows with it", async () => {
    await addUser("owner", "thomas");
    fakeFetch((url) => (url.includes("stripe.com") ? { status: 401, json: {} } : url.includes("twilio.com") ? { json: { status: "active" } } : { json: {} }));
    const r = await runChecks();
    expect(row(r, /^Stripe \(card payments\)/).status).toBe("down");
    expect(row(r, /^Resend/).status).toBe("ok");
    expect(row(r, /^Database/).status).toBe("ok");
  });

  it("shows Down when an outside service doesn't answer at all", async () => {
    await addUser("owner", "thomas");
    fakeFetch((url) => { if (url.includes("resend.com")) throw new Error("connect timeout"); return url.includes("twilio.com") ? { json: { status: "active" } } : { json: {} }; });
    const r = await runChecks();
    expect(row(r, /^Resend/)).toMatchObject({ status: "down" });
    expect(row(r, /^Resend/).detail).toContain("connect timeout");
  });

  it("a payment problem turns card payments and the top line Down, and a stopped switch shows as a Warning", async () => {
    await addUser("owner", "thomas");
    allFine();
    await setSwitch("texts", true, "test");
    await recordFailure({ kind: "payment_hook", what: "A Stripe message could not be handled", error: "boom" });
    const r = await runChecks();
    expect(row(r, /pay by card/).status).toBe("down");
    expect(row(r, /Stripe tells us/).status).toBe("down");
    expect(row(r, /Stop switch: sign-up text/).status).toBe("warning");
    expect(row(r, /sign-up email and text/).status).toBe("warning");
    expect(r.overall).toBe("down");
  });

  it("remembers when a failing check last passed", async () => {
    await addUser("owner", "thomas");
    allFine();
    const first = await runChecks();
    fakeFetch((url) => (url.includes("stripe.com") ? { status: 500, json: {} } : url.includes("twilio.com") ? { json: { status: "active" } } : { json: {} }));
    const second = await runChecks();
    expect(row(second, /^Stripe \(card payments\)/)).toMatchObject({ status: "down", last_success: first.checked_at });
  });

  it("running the checks sends nothing and changes no business data", async () => {
    await addUser("owner", "thomas");
    const id = await addCustomer();
    const calls = allFine();
    await runChecks();
    expect(calls.every((c) => (c.init?.method ?? "GET") === "GET")).toBe(true);
    const sql = await db();
    const [n] = await sql<{ p: number; c: number; f: number }[]>`select (select count(*)::int from payments) as p, (select count(*)::int from clients) as c, (select count(*)::int from failures) as f`;
    expect(n).toEqual({ p: 0, c: 1, f: 0 });
    expect(id).toBeGreaterThan(0);
  });
});

describe("the database limits tracker", () => {
  const row = (r: Awaited<ReturnType<typeof runChecks>>, name: RegExp) => r.functions.find((f) => name.test(f.name))!;
  const month = { start: "2026-12-01T00:00:00Z", end: "2027-01-01T00:00:00Z" };
  const dec = (day: number) => new Date(`2026-12-${String(day).padStart(2, "0")}T00:00:00Z`).getTime();

  it("is OK with room to spare, warns from 70% or when the pace would run out, and is Down near the limit", () => {
    expect(meter(10, 100, "hours", "x", true, month, dec(16))).toMatchObject({ status: "ok", label: "10 of 100 hours (10%)" });
    expect(meter(72, 100, "hours", "x", true, month, dec(28)).status).toBe("warning");
    // 40 hours by the 9th is on course for about 155 by the end of the month.
    const pace = meter(40, 100, "hours", "x", true, month, dec(9));
    expect(pace.status).toBe("warning");
    expect(pace.detail).toMatch(/At this pace/);
    // The first two days are too early to judge a pace from.
    expect(meter(8, 100, "hours", "x", true, month, dec(2)).status).toBe("ok");
    expect(meter(96, 100, "hours", "x", true, month, dec(28)).status).toBe("down");
    expect(meter(0.03, 1, "GB", "x", false)).toMatchObject({ status: "ok", label: "0.03 of 1 GB (3%)" });
  });

  it("on a paid plan it only reports the number", () => {
    process.env.NEON_PLAN = "paid";
    expect(meter(400, 100, "hours", "x", true, month, dec(20))).toEqual({ status: "ok", label: "400 hours" });
  });

  it("storage is always measured; hours and data say Unknown until the Neon key is added, then show the numbers", async () => {
    await addUser("owner", "thomas", { email: "t@example.com" });
    fakeFetch((url) => (url.includes("twilio.com") ? { json: { status: "active" } } : { json: {} }));
    let r = await runChecks();
    expect(row(r, /^Database storage/).name).toMatch(/of 1 GB/);
    expect(row(r, /^Database hours/)).toMatchObject({ status: "unknown" });
    expect(row(r, /^Database hours/).detail).toMatch(/NEON_API_KEY/);
    process.env.NEON_API_KEY = "napi_test"; process.env.NEON_PROJECT_ID = "proj-1";
    const calls = fakeFetch((url) => (url.includes("console.neon.tech") ? { json: { project: { compute_time_seconds: 80 * 3600, data_transfer_bytes: 1024 ** 3, consumption_period_start: "2026-12-01T00:00:00Z", consumption_period_end: "2027-01-01T00:00:00Z" } } } : url.includes("twilio.com") ? { json: { status: "active" } } : { json: {} }));
    r = await runChecks();
    expect(row(r, /^Database hours/)).toMatchObject({ name: "Database hours this month: 80 of 100 hours (80%)", status: "warning" });
    expect(row(r, /^Database data sent/).name).toBe("Database data sent this month: 1.0 of 5 GB (20%)");
    const neon = calls.filter((c) => c.url.includes("console.neon.tech"));
    expect(neon).toHaveLength(1);
    expect(neon[0].init?.method ?? "GET").toBe("GET");
  });

  it("warns when an owner has no email for alerts, and the backup row follows the last download", async () => {
    const sql = await db();
    await addUser("owner", "thomas", { email: "t@example.com" });
    await addUser("owner", "brock");
    process.env.RESEND_API_KEY = "re_test"; process.env.EMAIL_FROM = "a@example.com";
    fakeFetch((url) => (url.includes("twilio.com") ? { json: { status: "active" } } : { json: {} }));
    let r = await runChecks();
    expect(row(r, /Owners are told/)).toMatchObject({ status: "warning" });
    expect(row(r, /Owners are told/).detail).toMatch(/brock has no email/);
    expect(row(r, /backup/i).status).toBe("unknown");
    await sql`insert into settings (key, value) values ('last_backup', ${JSON.stringify({ at: new Date().toISOString(), by: "thomas" })})`;
    r = await runChecks();
    expect(row(r, /backup/i).status).toBe("ok");
    await sql`update settings set value = ${JSON.stringify({ at: new Date(Date.now() - 20 * 86400000).toISOString(), by: "thomas" })} where key = 'last_backup'`;
    r = await runChecks();
    expect(row(r, /backup/i).status).toBe("warning");
    delete process.env.RESEND_API_KEY; delete process.env.EMAIL_FROM;
  });
});
