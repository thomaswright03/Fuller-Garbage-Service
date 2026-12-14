import "server-only";
import { db } from "./db";

/**
 * Stop switches: an owner can stop card payments, customer emails or the sign-up text at once, from
 * Settings, with no new deploy. A switch is a row in `settings` ("1" = stopped) and is read on every use,
 * so it takes effect on the very next request.
 *   payments: no new checkout page is opened, no new autopay is set up, and every autopay that is already
 *             running is paused in Stripe (pauseAllAutopay) until payments are started again.
 *   emails:   no email of any kind is sent to customers.
 *   texts:    the sign-up text is not sent.
 */
export const SWITCHES = ["payments", "emails", "texts"] as const;
export type Switch = (typeof SWITCHES)[number];
export const SWITCH_LABEL: Record<Switch, { name: string; on: string; off: string }> = {
  payments: { name: "Card payments", on: "Customers can pay by card and turn autopay on.", off: "Stopped: nobody can start a card payment or a new autopay, and autopay that was already running is paused in Stripe. A month that comes due while stopped is not charged later." },
  emails: { name: "Customer emails", on: "Welcome, can-update, password and card-declined emails go out.", off: "Stopped: no emails go to customers." },
  texts: { name: "Sign-up text", on: "New customers get one text with their sign-up link.", off: "Stopped: no texts go out." },
};
const key = (k: Switch) => `stop_${k}`;

export async function switches(): Promise<Record<Switch, boolean>> {
  const sql = await db();
  const rows = await sql<{ key: string; value: string }[]>`select key, value from settings where key in ${sql(SWITCHES.map(key))}`;
  const on = new Set(rows.filter((r) => r.value === "1").map((r) => r.key));
  return { payments: on.has(key("payments")), emails: on.has(key("emails")), texts: on.has(key("texts")) };
}

/** True when an owner has stopped this. If the database can't be read we say "not stopped" and let the send fail on its own. */
export async function stopped(k: Switch): Promise<boolean> {
  try {
    return (await switches())[k];
  } catch {
    return false;
  }
}

export async function setSwitch(k: Switch, stop: boolean, by: string) {
  const sql = await db();
  await sql`insert into settings (key, value) values (${key(k)}, ${stop ? "1" : "0"}) on conflict (key) do update set value = excluded.value`;
  const note = JSON.stringify({ by, at: new Date().toISOString(), stop });
  await sql`insert into settings (key, value) values (${key(k) + "_changed"}, ${note}) on conflict (key) do update set value = excluded.value`;
}
