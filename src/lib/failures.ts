import "server-only";
import { db } from "./db";

/**
 * Things that went wrong on their own: a Stripe message we couldn't handle, an email or text that didn't
 * send, autopay that couldn't be started or stopped. Each one is a row owners see in Settings (retry or
 * dismiss), and the important ones email the owners. Recording a failure never throws.
 */
export type FailureKind = "payment_hook" | "autopay" | "email" | "text";
export const FAILURE_LABEL: Record<FailureKind, string> = { payment_hook: "Card payment message from Stripe", autopay: "Autopay", email: "Email", text: "Text" };

export type Failure = { id: number; kind: FailureKind; client_id: number | null; client_name: string | null; what: string; error: string | null; created_at: Date; resolved_at: Date | null };

export async function recordFailure(f: { kind: FailureKind; clientId?: number | null; what: string; error?: unknown }): Promise<void> {
  const text = f.error == null ? null : String((f.error as Error)?.message ?? f.error).slice(0, 500);
  try {
    const sql = await db();
    await sql`insert into failures (kind, client_id, what, error) values (${f.kind}, ${f.clientId ?? null}, ${f.what.slice(0, 300)}, ${text})`;
  } catch (e) {
    console.error("Could not record a failure:", f.kind, f.what, text, e);
    return;
  }
  // Payment problems are told to the owners right away; sends only once several pile up.
  try {
    if (f.kind === "payment_hook" || f.kind === "autopay") await alertOwners(`${FAILURE_LABEL[f.kind]} problem`, [f.what, text ? `What the system said: ${text}` : ""]);
    else {
      const sql = await db();
      const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from failures where kind in ('email','text') and resolved_at is null and created_at > now() - interval '1 hour'`;
      if (n >= 3) await alertOwners("Emails or texts are failing", [`${n} emails or texts to customers didn't send in the last hour.`, f.what]);
    }
  } catch (e) {
    console.error("Could not alert the owners:", e);
  }
}

/** Emails every owner who has an email on their profile. At most one alert per subject every 30 minutes. */
async function alertOwners(subject: string, lines: string[]) {
  const sql = await db();
  const key = `alert_sent:${subject}`;
  const [last] = await sql<{ value: string }[]>`select value from settings where key = ${key}`;
  if (last && Date.now() - Date.parse(last.value) < 30 * 60_000) return;
  const owners = await sql<{ email: string | null; phone: string | null }[]>`select email, phone from users where role = 'owner' and active`;
  const [texts] = await sql<{ value: string }[]>`select value from settings where key = 'alert_texts'`;
  const byText = texts?.value === "1";
  if (!owners.some((o) => o.email || (byText && o.phone))) return;
  await sql`insert into settings (key, value) values (${key}, ${new Date().toISOString()}) on conflict (key) do update set value = excluded.value`;
  const { BRAND, appUrl, emailHtml, sendEmail, sendSms } = await import("./notify");
  const mail = emailHtml({ heading: subject, lines: [...lines.filter(Boolean), "Open Settings in the owner portal to see it, try it again or dismiss it."], button: { label: "Open Settings", url: `${appUrl()}/owner/settings` }, footer: `${BRAND} · sent to owners only` });
  // An alert goes out even when customer emails are stopped, and a failed alert is not itself recorded (no loops).
  for (const o of owners) if (o.email) await sendEmail({ to: o.email, subject: `${BRAND}: ${subject}`, ...mail, internal: true });
  // A second way to reach the owners that doesn't depend on email working. Off until an owner turns it on in Settings.
  if (byText) for (const o of owners) if (o.phone) await sendSms(o.phone, `${BRAND}: ${subject}. Open Settings in the owner portal.`, { internal: true });
}

export async function openFailures(limit = 50): Promise<Failure[]> {
  const sql = await db();
  return sql<Failure[]>`select f.id, f.kind, f.client_id, c.name as client_name, f.what, f.error, f.created_at, f.resolved_at
    from failures f left join clients c on c.id = f.client_id where f.resolved_at is null order by f.created_at desc limit ${limit}`;
}

/** Customers who paid with autopay ticked but have no autopay running: the subscription never got made. */
export async function autopayMissing(): Promise<{ id: number; name: string; paid_on: string }[]> {
  const sql = await db();
  return sql<{ id: number; name: string; paid_on: string }[]>`
    select c.id, c.name, max(p.paid_on)::text as paid_on from payments p join clients c on c.id = p.client_id
    where p.note = 'Paid online, autopay set up' and p.paid_on > current_date - 60 and c.stripe_subscription_id is null and c.status = 'active'
      and not exists (select 1 from settings s where s.key = 'autopay_ok:' || c.id)
    group by c.id, c.name order by 3 desc`;
}

/** How many failures are waiting. Shown as a number on Settings; the details stay behind the owner PIN. */
export async function openFailureCount(): Promise<number> {
  try {
    const sql = await db();
    const [r] = await sql<{ n: number }[]>`select count(*)::int as n from failures where resolved_at is null`;
    return r.n;
  } catch {
    return 0;
  }
}

/** Where owner alerts go: how many owners have an email, how many a phone, and whether texting them is on. */
export async function alertRoutes(): Promise<{ owners: number; withEmail: number; withPhone: number; texts: boolean }> {
  const sql = await db();
  const [r] = await sql<{ owners: number; e: number; p: number }[]>`select count(*)::int as owners, count(*) filter (where email is not null and email <> '')::int as e, count(*) filter (where phone is not null and phone <> '')::int as p from users where role = 'owner' and active`;
  const [t] = await sql<{ value: string }[]>`select value from settings where key = 'alert_texts'`;
  return { owners: r.owners, withEmail: r.e, withPhone: r.p, texts: t?.value === "1" };
}

export async function resolveFailure(id: number) {
  const sql = await db();
  await sql`update failures set resolved_at = now() where id = ${id} and resolved_at is null`;
}

/** When Stripe last told us about a payment and we handled it (for the status page). */
export async function noteHookOk() {
  try {
    const sql = await db();
    await sql`insert into settings (key, value) values ('hook_last_ok', ${new Date().toISOString()}) on conflict (key) do update set value = excluded.value`;
  } catch { /* the status page just shows an older time */ }
}
