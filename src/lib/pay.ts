import "server-only";
import { db } from "./db";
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
  earned: number;
  paidOut: number;
};

/** Earnings for every employee (or one) between from..to (inclusive ISO dates). */
export async function payroll(from: string, to: string, onlyUser?: number): Promise<PayLine[]> {
  const sql = await db();
  const users = await sql<{ id: number; name: string; pay_type: string; hourly_rate: number; per_can_rate: number; since: string }[]>`
    select id, name, pay_type, hourly_rate, per_can_rate, ((created_at at time zone ${TZ})::date)::text as since from users
    where active and (${onlyUser ?? null}::int is null or id = ${onlyUser ?? null}::int)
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
  // Zone runs: each zone + night + run (curb or back-up) where they marked at least one stop done.
  const runs = await sql<{ user_id: number; runs: number }[]>`
    select s.user_id, count(distinct (c.zone_id, s.service_date, s.kind))::int as runs from services s join clients c on c.id = s.client_id
    where s.service_date between ${from} and ${to} and s.user_id is not null and s.status = 'done' and c.zone_id is not null
    group by s.user_id`;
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
    else if (u.pay_type === "per_zone") earned = (runs.find((x) => x.user_id === u.id)?.runs || 0) * runPay;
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
      runs: runs.find((x) => x.user_id === u.id)?.runs || 0,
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
