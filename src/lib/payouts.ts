import "server-only";
import { db } from "./db";
import { knockPlan, payroll, type Run } from "./pay";
import { ownerSettings } from "./owner";
import { TZ, addDays, cents, money, sumMoney, todayISO } from "./util";

/**
 * Paydays are the 10th, the 20th and the last day of every month. Each payday pays for the sales and work
 * since the payday before it, so nobody waits more than about ten days. A period is named by its payday (YYYY-MM-DD).
 */
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const lastDay = (y: number, m: number) => iso(y, m + 1, 0);

/** The payday on or after a date. */
function paydayOnOrAfter(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const last = lastDay(y, m);
  return d <= 10 ? iso(y, m, 10) : d <= 20 ? iso(y, m, 20) : last;
}
/** The payday before a payday. */
function paydayBefore(payDate: string): string {
  const [y, m, d] = payDate.split("-").map(Number);
  return d > 20 ? iso(y, m, 20) : d > 10 ? iso(y, m, 10) : lastDay(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1);
}

/** Is this a real payday key? Older links used the month (YYYY-MM), which meant its 10th. */
export function asPayday(p: string | null | undefined): string | null {
  if (!p) return null;
  if (/^\d{4}-\d{2}$/.test(p)) return `${p}-10`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p) || Number.isNaN(Date.parse(p + "T12:00:00Z"))) return null;
  return paydayOnOrAfter(p);
}

/** The period paid on `payDate`: from the payday before it up to the day before it. */
export function period(payDate: string) {
  const from = paydayBefore(payDate), to = addDays(payDate, -1);
  return { pay: payDate, from, to, payDate, prev: from, next: paydayOnOrAfter(addDays(payDate, 1)), tag: `(period:${from})` };
}
export const shortDay = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** The latest payday that has arrived (its period has ended). */
export function latestPay(today: string): string {
  const next = paydayOnOrAfter(today);
  return next === today ? today : paydayBefore(next);
}
/** The payday whose period is running today. */
export function currentPay(today: string): string {
  return paydayOnOrAfter(addDays(today, 1));
}

type Person = { id: number; name: string; role: string; active: boolean; twin_id: number | null; avatar: string | null; payout_method: string | null; payout_handle: string | null };
export type Cust = { id: string; address: string; start: string; on?: string };
export type CrewLine = { u: Person & { pay_type: string }; earned: number; paid: number; paidOn?: string; frozen: boolean; rate: string; stats: { n: number; t: string; warn?: boolean }[]; runs: Run[] };
export type KnockLine = { k: Person; plan: ReturnType<typeof knockPlan>; firsts: Cust[]; staying: Cust[]; waiting: Cust[]; earned: number; paid: number; paidOn?: string; frozen: boolean };

/**
 * Everything owed on one payday.
 * Can crew: their pay plan over the period's work.
 * Door knockers: every payment a customer of theirs made in the period earns them money, as long as the customer
 * is still with us on payday. A customer's first payment ever earns the first-month amount; each later monthly
 * payment earns the monthly amount. Customers pay by card (at sign-up, then autopay on the 1st), so nothing has to be checked by hand.
 * Once a payment to the employee is recorded for a period, the amount earned is frozen at what it was then.
 */
export async function periodPay(payDate: string) {
  const sql = await db();
  const st = await ownerSettings();
  const per = period(payDate);
  const today = todayISO();
  const inProgress = per.to >= today;

  const people = await sql<(Person & { pay_type: string; hourly_rate: number; per_can_rate: number; royalty_monthly: number; knock_first: number | null })[]>`
    select id, name, role, active, twin_id, avatar, payout_method, payout_handle, pay_type, hourly_rate::float, per_can_rate::float, royalty_monthly::float, knock_first::float
    from users order by role = 'owner', name`;
  const lines = await payroll(per.from, per.to < today ? per.to : today);
  const stops = await sql<{ user_id: number; done: number; skipped: number }[]>`
    select user_id, count(*) filter (where status = 'done')::int as done, count(*) filter (where status = 'skipped')::int as skipped
    from services where service_date between ${per.from} and ${per.to} and user_id is not null group by user_id`;
  const paidFor = await sql<{ user_id: number; kind: string; amt: number; on: string; frozen: number | null }[]>`
    select user_id, kind, sum(amount)::float as amt, max(paid_on)::text as on, (array_agg(earned::float order by created_at desc) filter (where earned is not null))[1] as frozen
    from payouts where period_from = ${per.from} or (period_from is null and note like ${"%" + per.tag}) group by user_id, kind`;

  // Every customer each knocker signed (their own signups, or their pins that became customers).
  const signups = await sql<{ user_id: number; id: string; cid: number | null; address: string; status: string; start: string; ended: string | null }[]>`
    select distinct on (x.user_id, c.id) x.user_id, 'c' || c.id as id, c.id as cid, c.address, c.status, coalesce(c.start_date, c.created_at::date)::text as start, c.ended_on::text as ended
    from (select signed_by as user_id, id as client_id from clients where signed_by is not null
          union select knocked_by, client_id from leads where knocked_by is not null and client_id is not null) x
    join clients c on c.id = x.client_id
    union all
    select l.knocked_by, 'l' || l.id, null, l.address, 'active', (l.created_at at time zone ${TZ})::date::text, null
    from leads l where l.status = 'client' and l.client_id is null and l.knocked_by is not null`;
  // Each customer's payments, oldest first: the first one ever is the "first month".
  const pays = await sql<{ client_id: number; paid_on: string; nth: number }[]>`
    select client_id, paid_on::text, row_number() over (partition by client_id order by paid_on, id)::int as nth
    from payments where client_id is not null and paid_on <= ${per.to}`;

  const crew: CrewLine[] = people.filter((u) => u.role !== "knocker").map((u) => {
    const l = lines.find((x) => x.user_id === u.id);
    const s = stops.find((x) => x.user_id === u.id);
    const paid = paidFor.find((x) => x.user_id === u.id && x.kind === "pay");
    const rate = u.pay_type === "per_zone" ? `${money(st.zone_run_pay)} / zone run` : u.pay_type === "per_can" ? `${money(u.per_can_rate)} / house` : u.pay_type === "hourly" ? `${money(u.hourly_rate)} / hour` : u.pay_type === "flat_zone" ? `${money(l?.zoneWeekly)} / week` : "Not paid";
    const missed = (l?.runList || []).filter((r) => !r.counted).length;
    const stats = [
      u.pay_type === "per_zone" ? { n: l?.runs || 0, t: "zone runs paid" } : u.pay_type === "hourly" ? { n: l?.hours || 0, t: "hours" } : { n: l?.houses || 0, t: "houses" },
      ...(u.pay_type === "per_zone" ? [{ n: missed, t: "runs not finished", warn: missed > 0 }] : []),
      { n: s?.done || 0, t: "stops done" },
      { n: s?.skipped || 0, t: "skipped", warn: (s?.skipped || 0) > 0 },
    ];
    const frozen = paid?.frozen != null;
    return { u, earned: frozen ? Number(paid!.frozen) : l?.earned || 0, paid: paid?.amt || 0, paidOn: paid?.on, frozen, rate, stats, runs: l?.runList || [] };
  }).filter((c) => (c.u.role === "owner" ? c.earned > 0 || c.paid > 0 || c.stats.some((x) => x.t === "stops done" && x.n > 0) : c.u.active || c.earned > 0 || c.paid > 0));

  const kn: KnockLine[] = people.filter((u) => u.role !== "employee").map((k) => {
    const plan = knockPlan(k);
    const firsts: Cust[] = [], staying: Cust[] = [], waiting: Cust[] = [];
    for (const x of signups.filter((s) => s.user_id === k.id && s.start <= per.payDate)) {
      // Gone by payday: not paid for.
      const gone = x.status === "cancelled" && (!x.ended || x.ended <= per.payDate);
      if (gone) continue;
      const mine = x.cid == null ? [] : pays.filter((p) => p.client_id === x.cid);
      const c = { id: x.id, address: x.address, start: x.start };
      if (mine.length === 0) { waiting.push(c); continue; }
      for (const p of mine.filter((p) => p.paid_on >= per.from)) (p.nth === 1 ? firsts : staying).push({ ...c, id: `${x.id}-${p.nth}`, on: p.paid_on });
    }
    const paid = paidFor.find((x) => x.user_id === k.id && x.kind === "royalty");
    const frozen = paid?.frozen != null;
    const earned = cents(firsts.length * plan.first + staying.length * plan.monthly);
    return { k, plan, firsts, staying, waiting, earned: frozen ? Number(paid!.frozen) : earned, paid: paid?.amt || 0, paidOn: paid?.on, frozen };
  }).filter((c) => (c.k.role === "owner" ? c.earned > 0 || c.paid > 0 || c.firsts.length + c.staying.length > 0 : c.k.active || c.earned > 0 || c.paid > 0));

  const owedOf = (x: { earned: number; paid: number }) => Math.max(0, cents(x.earned - x.paid));
  const all = [...crew.map((c) => ({ ...c, id: c.u.id, name: c.u.name, kind: "pay" as const })), ...kn.map((c) => ({ ...c, id: c.k.id, name: c.k.name, kind: "royalty" as const }))];
  const earning = all.filter((x) => x.earned > 0);
  return {
    per, inProgress, crew, kn, owedOf,
    crewTotal: sumMoney(crew.map((c) => c.earned)),
    knTotal: sumMoney(kn.map((c) => c.earned)),
    owed: sumMoney(all.map(owedOf)),
    toPay: earning.length,
    paidCount: earning.filter((x) => owedOf(x) === 0).length,
    unpaid: all.filter((x) => owedOf(x) > 0).map((x) => ({ id: x.id, name: x.name, kind: x.kind, owed: owedOf(x) })),
  };
}

/** Finished periods before `payDate` (up to `back` of them) where someone is still owed money. */
export async function earlierOwed(payDate: string, back = 9) {
  const sql = await db();
  // Nothing can be owed from before the business had any work or customers.
  const [first] = await sql<{ d: string | null }[]>`select least((select min(service_date) from services), (select min(coalesce(start_date, created_at::date)) from clients))::text as d`;
  if (!first?.d) return [];
  const out: { pay: string; from: string; to: string; owed: number; people: number }[] = [];
  let p = period(payDate).prev;
  for (let i = 0; i < back; i++) {
    const per = period(p);
    if (per.payDate < first.d) break;
    // A period with no work, no customer payments and no flat weekly pay can't owe anyone: skip the full sums.
    const [any] = await sql<{ yes: boolean }[]>`
      select (exists (select 1 from services where service_date between ${per.from} and ${per.to})
        or exists (select 1 from payments where paid_on between ${per.from} and ${per.to})
        or exists (select 1 from time_entries where (start_at at time zone ${TZ})::date between ${per.from} and ${per.to})
        or exists (select 1 from users where pay_type = 'flat_zone')) as yes`;
    if (!any.yes) { p = per.prev; continue; }
    const r = await periodPay(p);
    if (!r.inProgress && r.owed > 0) out.push({ pay: p, from: per.from, to: per.to, owed: r.owed, people: r.unpaid.length });
    p = per.prev;
  }
  return out;
}

/** A door knocker's own view: what is owed from finished periods, and what the next payday looks like so far. */
export async function knockerSummary(userId: number) {
  const today = todayISO();
  const next = await periodPay(currentPay(today));
  const line = next.kn.find((c) => c.k.id === userId);
  let owed = 0;
  let p = latestPay(today);
  for (let i = 0; i < 9; i++) {
    const r = await periodPay(p);
    const mine = r.kn.find((c) => c.k.id === userId);
    if (mine) owed += r.owedOf(mine);
    p = r.per.prev;
  }
  return {
    owed, payDate: next.per.payDate, from: next.per.from,
    plan: line?.plan ?? null, firsts: line?.firsts ?? [], staying: line?.staying ?? [], waiting: line?.waiting ?? [], onTrack: line?.earned ?? 0,
  };
}
