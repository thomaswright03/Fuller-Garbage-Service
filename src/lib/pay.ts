import "server-only";
import { db } from "./db";
import { UNPAID_RULE_FROM } from "./stops";
import { TZ, daysBetween, todayISO } from "./util";

export type PayLine = {
  user_id: number;
  name: string;
  pay_type: string;
  hours: number;
  cans: number;
  /** Houses done (each curb or back-up stop). "Per house" crew are paid on this. */
  houses: number;
  zoneWeekly: number;
  runs: number;
  /** Every zone run they led in the range, counted for pay or not. */
  runList: Run[];
  earned: number;
  paidOut: number;
};

export type Run = { zone: string; date: string; kind: "out" | "in"; handled: number; size: number; counted: boolean };

/**
 * Zone runs in a date range. A run belongs to whoever marked the most stops done in it, and it only
 * counts for pay when enough of the zone was handled (done or skipped with a reason): Settings, 80% to start.
 * Houses on hold that night are left out of the zone's size.
 */
export async function zoneRuns(from: string, to: string): Promise<(Run & { user_id: number })[]> {
  const sql = await db();
  const [sh] = await sql<{ value: string }[]>`select value from settings where key = 'run_done_share'`;
  const share = sh && Number(sh.value) > 0 ? Math.min(100, Number(sh.value)) / 100 : 0.8;
  const [od] = await sql<{ value: string }[]>`select value from settings where key = 'unpaid_off_day'`;
  const offDay = od && od.value !== "" && Number(od.value) >= 0 ? Number(od.value) : 5;
  return sql<(Run & { user_id: number })[]>`
    with st as (
      select c.zone_id, s.service_date, s.kind, s.user_id, count(*) filter (where s.status = 'done') as done, count(*) as handled
      from services s join clients c on c.id = s.client_id
      where s.service_date between ${from} and ${to} and s.user_id is not null and c.zone_id is not null
      group by 1, 2, 3, 4),
    run as (
      select st.zone_id, st.service_date, st.kind, sum(st.handled)::int as handled, max(st.done) as top,
        (array_agg(st.user_id order by st.done desc, st.user_id))[1] as user_id
      from st group by 1, 2, 3),
    sized as (
      select run.*, (select count(*)::int from clients c2 where c2.zone_id = run.zone_id
          and coalesce(c2.start_date, c2.created_at::date) <= run.service_date
          and (c2.ended_on is null or c2.ended_on >= run.service_date) and not (c2.status = 'cancelled' and c2.ended_on is null)
          and not exists (select 1 from customer_holds h where h.client_id = c2.id and run.service_date between h.start_date and h.end_date)
          -- Customers whose payment is late past the grace days aren't on the route, so they don't count against the run.
          and not (run.service_date >= ${UNPAID_RULE_FROM}::date and coalesce((select max(p.paid_on) + interval '1 month' from payments p where p.client_id = c2.id and p.paid_on <= run.service_date),
              coalesce(c2.start_date, c2.created_at::date)::timestamp) + make_interval(days => ${offDay}::int) < run.service_date)) as size
      from run where run.top > 0)
    select sized.user_id, z.name as zone, sized.service_date::text as date, sized.kind, sized.handled, greatest(sized.size, sized.handled) as size,
      (sized.handled >= ceil(greatest(sized.size, sized.handled) * ${share}::float)) as counted
    from sized join zones z on z.id = sized.zone_id order by sized.service_date, z.name, sized.kind`;
}

/** Earnings for every employee (or one) between from..to (inclusive ISO dates). */
export async function payroll(from: string, to: string, onlyUser?: number): Promise<PayLine[]> {
  const sql = await db();
  const users = await sql<{ id: number; name: string; pay_type: string; hourly_rate: number; per_can_rate: number; since: string }[]>`
    select id, name, pay_type, hourly_rate, per_can_rate, ((created_at at time zone ${TZ})::date)::text as since from users
    where (${onlyUser ?? null}::int is null or id = ${onlyUser ?? null}::int)
    order by role desc, name`;
  const hours = await sql<{ user_id: number; hours: number }[]>`
    select user_id, coalesce(sum(extract(epoch from (coalesce(end_at, now()) - start_at)) / 3600), 0)::float as hours
    from time_entries
    where (start_at at time zone ${TZ})::date between ${from} and ${to}
    group by user_id`;
  const cans = await sql<{ user_id: number; cans: number; houses: number }[]>`
    select user_id, coalesce(sum(cans), 0)::int as cans, count(*)::int as houses from services
    where service_date between ${from} and ${to} and user_id is not null and status = 'done'
    group by user_id`;
  const zones = await sql<{ user_id: number; weekly: number }[]>`
    select ez.user_id, coalesce(sum(coalesce(ez.flat_rate, z.flat_rate)), 0)::float as weekly
    from employee_zones ez join zones z on z.id = ez.zone_id group by ez.user_id`;
  const runList = await zoneRuns(from, to);
  const runs = (id: number) => runList.filter((r) => r.user_id === id && r.counted).length;
  const [rp] = await sql<{ value: string }[]>`select value from settings where key = 'zone_run_pay'`;
  const runPay = rp && rp.value !== "" ? Number(rp.value) : 20;
  const paid = await sql<{ user_id: number; amt: number }[]>`
    select user_id, coalesce(sum(amount), 0)::float as amt from payouts
    where paid_on between ${from} and ${to} group by user_id`;

  const today = todayISO();
  const end = to < today ? to : today;

  return users.map((u) => {
    const h = hours.find((x) => x.user_id === u.id)?.hours || 0;
    const c = cans.find((x) => x.user_id === u.id)?.cans || 0;
    const houses = cans.find((x) => x.user_id === u.id)?.houses || 0;
    const zw = zones.find((x) => x.user_id === u.id)?.weekly || 0;
    let earned = 0;
    if (u.pay_type === "hourly") earned = h * u.hourly_rate;
    else if (u.pay_type === "per_can") earned = houses * u.per_can_rate;
    else if (u.pay_type === "per_zone") earned = runs(u.id) * runPay;
    else if (u.pay_type === "flat_zone") {
      const begin = from > u.since ? from : u.since;
      const days = Math.max(0, daysBetween(begin, end) + 1);
      earned = (zw * days) / 7;
    }
    else if (u.pay_type === "none") earned = 0;
    return {
      user_id: u.id,
      name: u.name,
      pay_type: u.pay_type,
      hours: Math.round(h * 100) / 100,
      cans: c,
      houses,
      zoneWeekly: zw,
      runs: runs(u.id),
      runList: runList.filter((r) => r.user_id === u.id),
      earned: Math.round(earned * 100) / 100,
      paidOut: paid.find((x) => x.user_id === u.id)?.amt || 0,
    };
  });
}

export const PAY_TYPE_LABEL: Record<string, string> = {
  hourly: "Hourly",
  per_can: "Per house",
  per_zone: "Per zone run",
  flat_zone: "Flat zone rate",
  none: "No pay (owner)",
};

/** A door knocker's pay plan: `first` for each new customer (their first month), `monthly` for each later month they stay. */
export function knockPlan(u: { knock_first: number | string | null; royalty_monthly: number | string }) {
  const monthly = Number(u.royalty_monthly) || 0;
  const first = u.knock_first == null ? monthly : Number(u.knock_first) || 0;
  const m = (n: number) => "$" + (n % 1 ? n.toFixed(2) : String(n));
  const label = !first && !monthly ? "No pay set"
    : !monthly ? `${m(first)} per new customer`
    : first === monthly ? `${m(monthly)}/mo per active customer`
    : `${m(first)} first month, then ${m(monthly)}/mo`;
  return { first, monthly, label };
}
