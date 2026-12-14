import "server-only";
import { db } from "./db";
import type { User } from "./auth";
import { clockNow, ownerSettings } from "./owner";
import { stopsFor, type Stop } from "./stops";
import { addDays, colorName, startOfWeek, todayISO, weekdayOf } from "./util";
import { cityPickupDay } from "./holidays";

export type RunState = "Done" | "In progress" | "Not started" | "Late" | "Not finished";
export type Run = {
  key: string; zoneId: number | null; zone: string; color: string; kind: "out" | "in"; date: string; stops: Stop[];
  done: number; skipped: number; left: number; state: RunState;
};

/** One zone's stops for a date and run kind, grouped into runs. `deadline` is "HH:MM" today, or null for a past day. */
function toRuns(list: Stop[], kind: "out" | "in", date: string, past: boolean, deadlinePassed: boolean): Run[] {
  const byZone = new Map<string, Stop[]>();
  for (const s of list) byZone.set(String(s.zone_id ?? "none"), [...(byZone.get(String(s.zone_id ?? "none")) || []), s]);
  return [...byZone].map(([k, stops]) => {
    const s0 = stops[0];
    const done = stops.filter((s) => s.status === "done").length, skipped = stops.filter((s) => s.status === "skipped").length, left = stops.length - done - skipped;
    const state: RunState = left === 0 ? "Done" : past ? "Not finished" : deadlinePassed ? "Late" : done + skipped > 0 ? "In progress" : "Not started";
    return { key: `${date}-${kind}-${k}`, zoneId: s0.zone_id ?? null, zone: s0.zone_name ? `(${colorName(s0.zone_color)}) ${s0.zone_name}` : "Houses with no zone", color: s0.zone_color || "#dc2626", kind, date, stops, done, skipped, left, state };
  });
}

/**
 * Every run for a day: the back-up runs (pickup that day) and the curb runs (that night).
 * Today's runs turn Late once the "done by" time in Settings has passed; a past day's unfinished runs are Not finished.
 */
export async function runsFor(date: string, me: User): Promise<Run[]> {
  const today = todayISO(), past = date < today;
  const [inStops, outStops, st] = await Promise.all([stopsFor(date, "in", me), stopsFor(date, "out", me), ownerSettings()]);
  const now = clockNow();
  return [...toRuns(inStops, "in", date, past, !past && now >= st.alert_in), ...toRuns(outStops, "out", date, past, !past && now >= st.alert_out)];
}

/**
 * What's wrong on the can crew side (the yellow count next to Status page): runs in the next two weeks with
 * nobody on them, runs past their deadline today, last night's curb runs that weren't finished, stops skipped today, and open problems.
 */
export async function statusAlerts(me: User): Promise<{ uncovered: number; late: number; lastNight: number; skipped: number; problems: number; total: number }> {
  const sql = await db();
  const today = todayISO();
  const [runs, yest, [{ open }]] = await Promise.all([
    runsFor(today, me), runsFor(addDays(today, -1), me),
    sql<{ open: number }[]>`select count(*)::int as open from problem_reports where status = 'open'`,
  ]);
  const late = runs.filter((r) => r.state === "Late").length;
  const lastNight = yest.filter((r) => r.kind === "out" && r.state === "Not finished").length;
  const skipped = runs.reduce((a, r) => a + r.skipped, 0);
  const uncovered = (await coverage()).filter((x) => !x.who.length).length;
  return { uncovered, late, lastNight, skipped, problems: open, total: uncovered + late + lastNight + skipped + open };
}

export type Slot = {
  date: string; kind: "out" | "in"; zoneId: number | null; zone: string; color: string; houses: number;
  /** First names of who has it: the zone's crew, or one person covering just this run. Empty = nobody. */
  who: string[]; cover: { id: number; name: string } | null;
};

/** Whose pickup falls on each date (city holiday rules plus the owner's late-week switch), for a run of days. */
export async function pickupDays(from: string, days: number): Promise<Map<string, string | null>> {
  const sql = await db();
  const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
  const shifts = new Set((await sql<{ w: string }[]>`select to_char(week_start, 'YYYY-MM-DD') as w from holiday_shifts where week_start between ${startOfWeek(from)} and ${addDays(from, days)}`).map((r) => r.w));
  return new Map(dates.map((d) => [d, shifts.has(startOfWeek(d)) ? weekdayOf(addDays(d, -1)) : cityPickupDay(d).day]));
}

/**
 * The Status page's main question: for the next `days` days, does every curb run (cans out, the night before
 * pickup) and back-up run (cans back in, pickup day) have someone on it? One slot per zone per run.
 */
export async function coverage(days = 14): Promise<Slot[]> {
  const sql = await db();
  const today = todayISO();
  const dayOf = await pickupDays(today, days + 1);
  const groups = await sql<{ zone_id: number | null; name: string | null; color: string | null; day: string; n: number }[]>`
    select c.zone_id, z.name, z.color, d.day, count(distinct c.id)::int as n
    from clients c left join zones z on z.id = c.zone_id
      cross join lateral (values (coalesce(z.pickup_day, c.garbage_day)), (c.recycling_day)) as d(day)
    where c.status = 'active' and d.day is not null
    group by c.zone_id, z.name, z.color, d.day order by z.name nulls last`;
  const crew = await sql<{ zone_id: number; name: string }[]>`select ez.zone_id, u.name from employee_zones ez join users u on u.id = ez.user_id where u.active order by u.name`;
  const covers = await sql<{ zone_id: number | null; date: string; kind: string; user_id: number; name: string; n: number }[]>`
    select c.zone_id, to_char(a.service_date, 'YYYY-MM-DD') as date, a.kind, a.user_id, u.name, count(*)::int as n
    from stop_assignments a join clients c on c.id = a.client_id join users u on u.id = a.user_id
    where a.service_date between ${today} and ${addDays(today, days)} and u.active and c.status = 'active'
    group by c.zone_id, a.service_date, a.kind, a.user_id, u.name`;
  const out: Slot[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    for (const kind of ["in", "out"] as const) {
      const pickup = dayOf.get(kind === "in" ? date : addDays(date, 1));
      if (!pickup) continue;
      for (const g of groups.filter((x) => x.day === pickup)) {
        const c = covers.filter((x) => x.zone_id === g.zone_id && x.date === date && x.kind === kind).sort((a, b) => b.n - a.n)[0];
        const cover = c && c.n >= g.n ? { id: c.user_id, name: c.name } : null;
        const zoneCrew = crew.filter((x) => x.zone_id === g.zone_id).map((x) => x.name.split(" ")[0]);
        out.push({ date, kind, zoneId: g.zone_id, zone: g.name ? `(${colorName(g.color)}) ${g.name}` : "Houses with no zone", color: g.color || "#dc2626", houses: g.n, who: cover ? [cover.name.split(" ")[0]] : zoneCrew, cover });
      }
    }
  }
  return out;
}
