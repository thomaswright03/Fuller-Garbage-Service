import "server-only";
import { db } from "./db";
import type { User } from "./auth";
import { stopsFor } from "./stops";
import { MONTHLY_PRICE, PAYOUT_DAY, TZ, addDays, startOfMonth, startOfWeek, todayISO } from "./util";

export type OwnerSettings = {
  business_name: string;
  monthly_price: number;
  payout_day: number;
  alert_out: string; // "21:00": curb run should be finished by
  alert_in: string; // "19:00": back-up run should be finished by
  zone_cap: number;
  zone_max_miles: number;
  /** Crew pay for one zone run (pay type "Per zone run"). */
  zone_run_pay: number;
  /** Smallest zone allowed (houses). */
  zone_min: number;
  /** Share of a zone (percent) that must be handled for a zone run to be paid. */
  run_done_share: number;
  /** Days a customer's payment can be late before they come off the crew's routes. */
  unpaid_off_day: number;
};

const DEFAULTS: OwnerSettings = { business_name: "The Garbage Service", monthly_price: MONTHLY_PRICE, payout_day: PAYOUT_DAY, alert_out: "21:00", alert_in: "19:00", zone_cap: 20, zone_max_miles: 0.5, zone_run_pay: 20, zone_min: 5, run_done_share: 80, unpaid_off_day: 5 };

export async function ownerSettings(): Promise<OwnerSettings> {
  const sql = await db();
  const rows = await sql<{ key: string; value: string }[]>`select key, value from settings where key in ('business_name','monthly_price','payout_day','alert_out','alert_in','zone_cap','zone_max_miles','zone_run_pay','zone_min','run_done_share','unpaid_off_day')`;
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    business_name: m.business_name || DEFAULTS.business_name,
    monthly_price: Number(m.monthly_price) || DEFAULTS.monthly_price,
    payout_day: Number(m.payout_day) || DEFAULTS.payout_day,
    alert_out: m.alert_out || DEFAULTS.alert_out,
    alert_in: m.alert_in || DEFAULTS.alert_in,
    zone_cap: Number(m.zone_cap) || DEFAULTS.zone_cap,
    zone_max_miles: Number(m.zone_max_miles) || DEFAULTS.zone_max_miles,
    zone_min: Number(m.zone_min) > 0 ? Number(m.zone_min) : DEFAULTS.zone_min,
    unpaid_off_day: m.unpaid_off_day != null && m.unpaid_off_day !== "" && Number(m.unpaid_off_day) >= 0 ? Math.min(28, Number(m.unpaid_off_day)) : DEFAULTS.unpaid_off_day,
    run_done_share: Number(m.run_done_share) > 0 ? Math.min(100, Number(m.run_done_share)) : DEFAULTS.run_done_share,
    zone_run_pay: m.zone_run_pay != null && m.zone_run_pay !== "" ? Number(m.zone_run_pay) : DEFAULTS.zone_run_pay,
  };
}

/** "HH:MM" in the business time zone right now. */
export function clockNow(): string {
  return new Date().toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

export function prettyTime(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export type Alert = { tone: "red" | "amber"; title: string; detail: string; href: string };

/** Things that need an owner today: late runs, open problems, uncovered houses, skipped stops. */
export async function ownerAlerts(me: User): Promise<Alert[]> {
  const sql = await db();
  const s = await ownerSettings();
  const today = todayISO();
  const now = clockNow();
  const [out, back] = await Promise.all([stopsFor(today, "out", me), stopsFor(today, "in", me)]);
  const alerts: Alert[] = [];
  const left = (x: typeof out) => x.filter((st) => st.status === "todo").length;
  if (now >= s.alert_in && left(back) > 0) alerts.push({ tone: "red", title: `${left(back)} back-up ${left(back) === 1 ? "stop" : "stops"} not done`, detail: `Should be finished by ${prettyTime(s.alert_in)}.`, href: "/owner/crew" });
  if (now >= s.alert_out && left(out) > 0) alerts.push({ tone: "red", title: `${left(out)} curb ${left(out) === 1 ? "stop" : "stops"} not done`, detail: `Should be finished by ${prettyTime(s.alert_out)}.`, href: "/owner/crew" });
  const [{ open }] = await sql<{ open: number }[]>`select count(*)::int as open from problem_reports where status = 'open'`;
  if (open) alerts.push({ tone: "amber", title: `${open} open ${open === 1 ? "problem" : "problems"} from the crew`, detail: "Damaged cans, HOA notes and other reports.", href: "/owner/problems" });
  const skipped = [...out, ...back].filter((x) => x.status === "skipped").length;
  if (skipped) alerts.push({ tone: "amber", title: `${skipped} ${skipped === 1 ? "stop" : "stops"} skipped today`, detail: "See why on the dispatch board.", href: "/owner/crew" });
  const [{ needs, nocrew }] = await sql<{ needs: number; nocrew: number }[]>`
    select count(*) filter (where c.zone_id is null)::int as needs,
      count(*) filter (where c.zone_id is not null and not exists (select 1 from employee_zones ez join users u on u.id = ez.user_id and u.active where ez.zone_id = c.zone_id))::int as nocrew
    from clients c where c.status <> 'cancelled'`;
  if (needs) alerts.push({ tone: "red", title: `${needs} ${needs === 1 ? "customer needs" : "customers need"} a zone`, detail: "Their zone is full, too spread out, or none fits. Place them on the Zones page.", href: "/owner/zones/stragglers" });
  if (nocrew) alerts.push({ tone: "amber", title: `${nocrew} ${nocrew === 1 ? "customer is" : "customers are"} in a zone with no crew`, detail: "Assign someone to the zone.", href: "/owner/zones/crew" });
  return alerts;
}

export type Snapshot = {
  active: number; paused: number; mrr: number;
  signupsWeek: number; signupsMonth: number; cancelsMonth: number; churnPct: number | null;
  doorsToday: number; signupsToday: number;
  run: { out: { done: number; total: number }; in: { done: number; total: number } };
  months: { m: string; signups: number; cancels: number; revenue: number }[];
};

/** Numbers for the owner dashboard. Revenue is active customers × the monthly price. */
export async function snapshot(me: User): Promise<Snapshot> {
  const sql = await db();
  const s = await ownerSettings();
  const today = todayISO();
  const [c] = await sql<{ active: number; paused: number; week: number; month: number; cancels: number; active_start: number }[]>`
    select count(*) filter (where status = 'active')::int as active,
      count(*) filter (where status = 'paused')::int as paused,
      count(*) filter (where coalesce(start_date, created_at::date) >= ${startOfWeek(today)})::int as week,
      count(*) filter (where coalesce(start_date, created_at::date) >= ${startOfMonth(today)})::int as month,
      count(*) filter (where status = 'cancelled' and ended_on >= ${startOfMonth(today)})::int as cancels,
      count(*) filter (where coalesce(start_date, created_at::date) < ${startOfMonth(today)} and (ended_on is null or ended_on >= ${startOfMonth(today)}))::int as active_start
    from clients`;
  const [k] = await sql<{ doors: number; signups: number }[]>`
    select count(*)::int as doors, count(*) filter (where status = 'client')::int as signups
    from leads where (created_at at time zone ${TZ})::date = ${today}`;
  const [out, back] = await Promise.all([stopsFor(today, "out", me), stopsFor(today, "in", me)]);
  const run = (x: typeof out) => ({ done: x.filter((st) => st.status !== "todo").length, total: x.length });
  // Last 6 months: signups, cancellations, and revenue (customers active that month × price).
  const months: Snapshot["months"] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(today + "T12:00:00Z");
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - i);
    const from = d.toISOString().slice(0, 10);
    const next = new Date(d); next.setUTCMonth(next.getUTCMonth() + 1);
    const to = addDays(next.toISOString().slice(0, 10), -1);
    const [r] = await sql<{ signups: number; cancels: number; active: number }[]>`
      select count(*) filter (where coalesce(start_date, created_at::date) between ${from} and ${to})::int as signups,
        count(*) filter (where ended_on between ${from} and ${to})::int as cancels,
        count(*) filter (where coalesce(start_date, created_at::date) <= ${to} and (ended_on is null or ended_on >= ${from}))::int as active
      from clients`;
    months.push({ m: d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }), signups: r.signups, cancels: r.cancels, revenue: r.active * s.monthly_price });
  }
  return {
    active: c.active, paused: c.paused, mrr: c.active * s.monthly_price,
    signupsWeek: c.week, signupsMonth: c.month, cancelsMonth: c.cancels,
    churnPct: c.active_start ? Math.round((c.cancels / c.active_start) * 1000) / 10 : null,
    doorsToday: k.doors, signupsToday: k.signups,
    run: { out: run(out), in: run(back) },
    months,
  };
}
