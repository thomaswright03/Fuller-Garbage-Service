import { afterEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { asPayday, currentPay, latestPay, period } from "@/lib/payouts";
import { knockPlan } from "@/lib/pay";
import { renewDate, stripeDay, verifyWebhook } from "@/lib/stripe";
import { parseUsername } from "@/lib/customer";
import { e164 } from "@/lib/notify";
import { worst } from "@/lib/health";

afterEach(() => vi.useRealTimers());

describe("paydays: the 10th, the 20th and the last day of the month", () => {
  it("finds the payday a date falls on or before", () => {
    expect(asPayday("2026-12-01")).toBe("2026-12-10");
    expect(asPayday("2026-12-10")).toBe("2026-12-10");
    expect(asPayday("2026-12-11")).toBe("2026-12-20");
    expect(asPayday("2026-12-21")).toBe("2026-12-31");
    expect(asPayday("2027-02-21")).toBe("2027-02-28");
    expect(asPayday("2028-02-21")).toBe("2028-02-29");
  });
  it("reads an old month link as that month's 10th, and refuses nonsense", () => {
    expect(asPayday("2026-12")).toBe("2026-12-10");
    expect(asPayday("not-a-date")).toBeNull();
    expect(asPayday("")).toBeNull();
    expect(asPayday(null)).toBeNull();
  });
  it("each payday covers the days since the payday before it", () => {
    expect(period("2026-12-20")).toMatchObject({ from: "2026-12-10", to: "2026-12-19", next: "2026-12-31" });
    expect(period("2026-12-31")).toMatchObject({ from: "2026-12-20", to: "2026-12-30", next: "2027-01-10" });
    expect(period("2027-01-10")).toMatchObject({ from: "2026-12-31", to: "2027-01-09", next: "2027-01-20" });
    expect(period("2027-03-10")).toMatchObject({ from: "2027-02-28", to: "2027-03-09" });
  });
  it("periods never overlap or leave a gap across a whole year", () => {
    let pay = "2026-01-10";
    for (let i = 0; i < 36; i++) {
      const p = period(pay), n = period(p.next);
      expect(n.from).toBe(p.pay);
      expect(n.to >= n.from).toBe(true);
      pay = p.next;
    }
    expect(pay).toBe("2027-01-10");
  });
  it("knows the latest payday that has arrived and the one being earned now", () => {
    expect(latestPay("2026-12-14")).toBe("2026-12-10");
    expect(latestPay("2026-12-20")).toBe("2026-12-20");
    expect(latestPay("2027-01-05")).toBe("2026-12-31");
    expect(currentPay("2026-12-14")).toBe("2026-12-20");
    expect(currentPay("2026-12-20")).toBe("2026-12-31");
    expect(currentPay("2026-12-31")).toBe("2027-01-10");
  });
});

describe("door knocker pay plans", () => {
  it("first month and later months can differ", () => {
    expect(knockPlan({ knock_first: 10, royalty_monthly: 5 })).toEqual({ first: 10, monthly: 5, label: "$10 first month, then $5/mo" });
  });
  it("no first-month amount means the monthly amount from the start", () => {
    expect(knockPlan({ knock_first: null, royalty_monthly: "10" })).toMatchObject({ first: 10, monthly: 10 });
  });
  it("handles a one-time plan, nothing set, and junk", () => {
    expect(knockPlan({ knock_first: 12.5, royalty_monthly: 0 }).label).toBe("$12.50 per new customer");
    expect(knockPlan({ knock_first: null, royalty_monthly: 0 }).label).toBe("No pay set");
    expect(knockPlan({ knock_first: "abc", royalty_monthly: "abc" })).toMatchObject({ first: 0, monthly: 0 });
  });
});

describe("autopay renews one month after the payment, on the same day", () => {
  const on = (iso: string) => { vi.useFakeTimers(); vi.setSystemTime(new Date(`${iso}T19:00:00Z`)); };
  it("paid December 14 renews January 14", () => { on("2026-12-14"); expect(renewDate("2026-12-14")).toBe("2027-01-14"); });
  it("a day the next month doesn't have lands on its last day", () => { on("2027-01-31"); expect(renewDate("2027-01-31")).toBe("2027-02-28"); });
  it("a payment from earlier this month renews later this month if that day hasn't come", () => { on("2026-12-14"); expect(renewDate("2026-11-20")).toBe("2026-12-20"); });
  it("is always after today", () => { on("2026-12-14"); expect(renewDate("2026-10-05") > "2026-12-14").toBe(true); });
  it("dates a Stripe time by the Phoenix day, not the UTC day", () => {
    // 2026-12-15 03:30 UTC is still December 14 in Phoenix.
    expect(stripeDay(Date.UTC(2026, 11, 15, 3, 30) / 1000)).toBe("2026-12-14");
    expect(stripeDay(Date.UTC(2026, 11, 15, 8, 0) / 1000)).toBe("2026-12-15");
  });
});

describe("Stripe messages must be signed", () => {
  const sign = (body: string, t = Math.floor(Date.now() / 1000), secret = "whsec_not_real") => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
  const body = JSON.stringify({ type: "invoice.paid", data: { object: { id: "in_1" } } });
  it("accepts a correctly signed message", () => expect(verifyWebhook(body, sign(body))?.type).toBe("invoice.paid"));
  it("refuses a wrong signature, a changed body, an old message and a missing header", () => {
    expect(verifyWebhook(body, sign(body, undefined, "whsec_other"))).toBeNull();
    expect(verifyWebhook(body + " ", sign(body))).toBeNull();
    expect(verifyWebhook(body, sign(body, Math.floor(Date.now() / 1000) - 3600))).toBeNull();
    expect(verifyWebhook(body, null)).toBeNull();
    expect(verifyWebhook(body, "garbage")).toBeNull();
  });
  it("refuses a signed body that isn't JSON", () => expect(verifyWebhook("not json", sign("not json"))).toBeNull());
});

describe("small helpers", () => {
  it("customer usernames are an email or the last 10 digits of a phone", () => {
    expect(parseUsername("  Pat@Example.com ")).toEqual({ email: "pat@example.com" });
    expect(parseUsername("+1 (602) 555-0100")).toEqual({ phone: "6025550100" });
    expect(parseUsername("555-0100")).toBeNull();
    expect(parseUsername("")).toBeNull();
    expect(parseUsername(null)).toBeNull();
  });
  it("only US phone numbers are texted", () => {
    expect(e164("(602) 555-0100")).toBe("+16025550100");
    expect(e164("1-602-555-0100")).toBe("+16025550100");
    expect(e164("555-0100")).toBeNull();
    expect(e164("44 20 7946 0958 1")).toBeNull();
    expect(e164(null)).toBeNull();
  });
  it("the overall status is the worst one", () => {
    expect(worst(["ok", "ok"])).toBe("ok");
    expect(worst(["ok", "unknown"])).toBe("unknown");
    expect(worst(["warning", "unknown", "ok"])).toBe("warning");
    expect(worst(["ok", "down", "warning"])).toBe("down");
    expect(worst([])).toBe("ok");
  });
});

describe("money comes out to the cent", () => {
  it("rounds what was multiplied or split, and adds lists up without drifting", async () => {
    const { cents, sumMoney } = await import("@/lib/util");
    expect(cents(1.005)).toBe(1.01);
    expect(cents(33.333333)).toBe(33.33);
    expect(cents(0.1 + 0.2)).toBe(0.3);
    expect(cents(-2.675)).toBe(-2.68);
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
    expect(sumMoney(Array(3).fill(33.33))).toBe(99.99);
    expect(sumMoney(Array(1000).fill(0.07))).toBe(70);
    expect(sumMoney([null, undefined, 12.5])).toBe(12.5);
  });
});
