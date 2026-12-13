import "server-only";
import type { User } from "./auth";
import { stopsFor, type Stop } from "./stops";
import { payroll } from "./pay";
import { addDays, hourNow, orderStops, todayISO, weekdayOf } from "./util";

export type Run = "out" | "in";

export type RunData = {
  date: string;
  run: Run;
  stops: Stop[];
  counts: Record<Run, { total: number; handled: number }>;
  pickupDay: string;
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
export async function runData(me: User, wanted: string | undefined, forUserId: number | null = null): Promise<RunData> {
  const date = todayISO();
  const [out, back] = await Promise.all([
    stopsFor(date, "out", me, null, { forUserId }),
    stopsFor(date, "in", me, null, { forUserId }),
  ]);
  const run: Run = wanted === "out" || wanted === "in" ? wanted : defaultRun(out, back);
  const picked = run === "out" ? out : back;
  const count = (s: Stop[]) => ({ total: s.length, handled: s.filter((x) => x.status !== "todo").length });
  const payFor = me.role === "owner" ? forUserId : me.id;
  const [pay] = payFor && me.role !== "owner" && me.pay_type !== "none" ? await payroll(date, date, payFor) : [];
  return {
    date,
    run,
    stops: orderStops(picked),
    counts: { out: count(out), in: count(back) },
    pickupDay: run === "out" ? weekdayOf(addDays(date, 1)) : weekdayOf(date),
    earnedToday: pay ? pay.earned : null,
  };
}
