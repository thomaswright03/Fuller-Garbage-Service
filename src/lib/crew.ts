import "server-only";
import type { User } from "./auth";
import { stopsFor, type Stop } from "./stops";
import { payroll } from "./pay";
import { addDays, hourNow, streetOrder, todayISO, weekdayOf } from "./util";
import { scheduledDay } from "./stops";

/** Owner-set walking order first (per zone, set on Route order), then one side of the street and back down the other. */
function routeOrder(stops: Stop[]): Stop[] {
  const set = stops.filter((s) => s.route_pos != null).sort((a, b) => a.zone_id === b.zone_id ? a.route_pos! - b.route_pos! : (a.zone_id ?? 0) - (b.zone_id ?? 0));
  return [...set, ...streetOrder(stops.filter((s) => s.route_pos == null))];
}

export type Run = "out" | "in";

export type RunData = {
  date: string;
  run: Run;
  stops: Stop[];
  counts: Record<Run, { total: number; handled: number }>;
  pickupDay: string;
  /** Holiday week: pickups run a day late. */
  shifted: boolean;
  /** e.g. "Christmas week": why pickups moved. */
  holiday: string | null;
  earnedToday: number | null;
};

/** Which run to open by default: back up during the day, to the curb from 2pm on (or whichever has stops). */
function defaultRun(out: Stop[], back: Stop[]): Run {
  const preferred: Run = hourNow() >= 14 ? "out" : "in";
  const left = (s: Stop[]) => s.filter((x) => x.status === "todo").length;
  if (preferred === "in" && left(back) === 0 && left(out) > 0) return "out";
  if (preferred === "out" && left(out) === 0 && left(back) > 0) return "in";
  return preferred;
}

/** Today's two runs for a crew member (or, for an owner, everyone, or one person with forUserId). */
export async function runData(me: User, wanted: string | undefined, forUserId: number | null = null, zoneId: number | null = null): Promise<RunData> {
  const date = todayISO();
  const [out, back] = await Promise.all([
    stopsFor(date, "out", me, zoneId, { forUserId }),
    stopsFor(date, "in", me, zoneId, { forUserId }),
  ]);
  const run: Run = wanted === "out" || wanted === "in" ? wanted : defaultRun(out, back);
  const picked = run === "out" ? out : back;
  const count = (s: Stop[]) => ({ total: s.length, handled: s.filter((x) => x.status !== "todo").length });
  const payFor = me.role === "owner" ? forUserId : me.id;
  const [pay] = payFor && me.role !== "owner" && me.pay_type !== "none" ? await payroll(date, date, payFor) : [];
  return {
    date,
    run,
    stops: routeOrder(picked),
    counts: { out: count(out), in: count(back) },
    pickupDay: weekdayOf(run === "out" ? addDays(date, 1) : date),
    ...(await (async () => { const d = await scheduledDay(run === "out" ? addDays(date, 1) : date); return { shifted: d.shifted, holiday: d.holiday }; })()),
    earnedToday: pay ? pay.earned : null,
  };
}
