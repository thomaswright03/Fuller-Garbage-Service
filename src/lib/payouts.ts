import "server-only";
import { db } from "./db";
import { knockPlan, payroll, type Run } from "./pay";
import { ownerSettings } from "./owner";
import { TZ, money, todayISO } from "./util";

/** Pay period that is paid on the payout day of month `pay` (YYYY-MM): the 10th of the month before .. the 9th. */
export function period(pay: string, day: number) {
  const [y, m] = pay.split("-").map(Number);
  const iso = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10);
  const from = iso(y, m - 1, day), to = iso(y, m, day - 1), payDate = iso(y, m, day);
  const shift = (n: number) => new Date(Date.UTC(y, m - 1 + n, 15)).toISOString().slice(0, 7);
  return { pay, from, to, payDate, prev: shift(-1), next: shift(1), tag: `(period:${from})` };
}
export const shortDay = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** The latest pay month whose period has ended (its payout day has arrived). */
export function latestPay(today: string, day: number): string {
  return Number(today.slice(8, 10)) >= day ? today.slice(0, 7) : new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 15)).toISOString().slice(0, 7);
}
/** The pay month whose period is running today. */
export function currentPay(today: string, day: number): string {
  return period(latestPay(today, day), day).next;
}

type Person = { id: number; name: string; role: string; active: boolean; twin_id: number | null; avatar: string | null; payout_method: string | null; payout_handle: string | null };
export type Cust = { id: string; address: string; start: string };
export type CrewLine = { u: Person & { pay_type: string }; earned: number; paid: number; paidOn?: string; frozen: boolean; rate: string; stats: { n: number; t: string; warn?: boolean }[]; runs: Run[] };
export type KnockLine = { k: Person; plan: ReturnType<typeof knockPlan>; firsts: Cust[]; staying: Cust[]; waiting: Cust[]; earned: number; paid: number; paidOn?: string; frozen: boolean };

/**
 * Everything owed for one pay period.
 * Can crew: their pay plan over the period's work. Door knockers: each of their customers who has paid
 * the bill for the payout month and is still with us on the payout day earns the first-month amount
 * the first month they pay and the monthly amount after that. Once a payment is recorded for a period,
 * the amount earned is frozen at what it was then, so later rate changes don't rewrite the past.
 */
export async function periodPay(pay: string) {
  const sql = await db();
  const st = await ownerSettings();
  const day = st.payout_day || 10;
  const per = period(pay, day);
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

  // Every customer each knocker signed (their own signups, or their pins that became customers), and the months each has paid for.
  const signups = await sql<{ user_id: number; id: string; address: string; status: string; start: string; ended: string | null; months: string[] | null }[]>`
    select distinct on (x.user_id, c.id) x.user_id, 'c' || c.id as id, c.address, c.status, coalesce(c.start_date, c.created_at::date)::text as start, c.ended_on::text as ended,
      (select array_agg(distinct p.for_month) from payments p where p.client_id = c.id) as months
    from (select signed_by as user_id, id as client_id from clients where signed_by is not null
          union select knocked_by, client_id from leads where knocked_by is not null and client_id is not null) x
    join clients c on c.id = x.client_id
    union all
    select l.knocked_by, 'l' || l.id, l.address, 'active', (l.created_at at time zone ${TZ})::date::text, null, null
    from leads l where l.status = 'client' and l.client_id is null and l.knocked_by is not null`;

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
      // Gone by the payout day: not paid for.
      const gone = x.status === "cancelled" && (!x.ended || x.ended <= per.payDate);
      if (gone) continue;
      const months = x.months || [];
      const c = { id: x.id, address: x.address, start: x.start };
      if (!months.includes(pay)) waiting.push(c);
      // First-month amount: the first payday on or after they signed up that finds them paid.
      else if (!months.some((m) => m < pay && period(m, day).payDate >= x.start)) firsts.push(c);
      else staying.push(c);
    }
    const paid = paidFor.find((x) => x.user_id === k.id && x.kind === "royalty");
    const frozen = paid?.frozen != null;
    const earned = firsts.length * plan.first + staying.length * plan.monthly;
    return { k, plan, firsts, staying, waiting, earned: frozen ? Number(paid!.frozen) : earned, paid: paid?.amt || 0, paidOn: paid?.on, frozen };
  }).filter((c) => (c.k.role === "owner" ? c.earned > 0 || c.paid > 0 || c.firsts.length + c.staying.length > 0 : c.k.active || c.earned > 0 || c.paid > 0));

  const owedOf = (x: { earned: number; paid: number }) => Math.max(0, Math.round((x.earned - x.paid) * 100) / 100);
  const all = [...crew.map((c) => ({ ...c, id: c.u.id, name: c.u.name, kind: "pay" as const })), ...kn.map((c) => ({ ...c, id: c.k.id, name: c.k.name, kind: "royalty" as const }))];
  const earning = all.filter((x) => x.earned > 0);
  return {
    per, inProgress, crew, kn, owedOf,
    crewTotal: crew.reduce((a, c) => a + c.earned, 0),
    knTotal: kn.reduce((a, c) => a + c.earned, 0),
    owed: all.reduce((a, c) => a + owedOf(c), 0),
    toPay: earning.length,
    paidCount: earning.filter((x) => owedOf(x) === 0).length,
    unpaid: all.filter((x) => owedOf(x) > 0).map((x) => ({ id: x.id, name: x.name, kind: x.kind, owed: owedOf(x) })),
  };
}

/** Finished periods before `pay` (up to `back` of them) where someone is still owed money. */
export async function earlierOwed(pay: string, back = 6) {
  const st = await ownerSettings();
  const day = st.payout_day || 10;
  const sql = await db();
  // Nothing can be owed from before the business had any work or customers.
  const [first] = await sql<{ d: string | null }[]>`select least((select min(service_date) from services), (select min(coalesce(start_date, created_at::date)) from clients))::text as d`;
  if (!first?.d) return [];
  const out: { pay: string; from: string; to: string; owed: number; people: number }[] = [];
  let p = period(pay, day).prev;
  for (let i = 0; i < back; i++) {
    const per = period(p, day);
    if (per.payDate < first.d) break;
    const r = await periodPay(p);
    if (!r.inProgress && r.owed > 0) out.push({ pay: p, from: per.from, to: per.to, owed: r.owed, people: r.unpaid.length });
    p = per.prev;
  }
  return out;
}

/** A door knocker's own view: what is owed from finished periods, and what the next payday looks like so far. */
export async function knockerSummary(userId: number) {
  const st = await ownerSettings();
  const day = st.payout_day || 10;
  const today = todayISO();
  const next = await periodPay(currentPay(today, day));
  const line = next.kn.find((c) => c.k.id === userId);
  let owed = 0;
  let p = latestPay(today, day);
  for (let i = 0; i < 6; i++) {
    const r = await periodPay(p);
    const mine = r.kn.find((c) => c.k.id === userId);
    if (mine) owed += r.owedOf(mine);
    p = r.per.prev;
  }
  return {
    owed, payDate: next.per.payDate, billMonth: next.per.pay,
    plan: line?.plan ?? null, firsts: line?.firsts ?? [], staying: line?.staying ?? [], waiting: line?.waiting ?? [], onTrack: line?.earned ?? 0,
  };
}
