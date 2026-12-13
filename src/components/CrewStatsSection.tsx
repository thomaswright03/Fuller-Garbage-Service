import Icon from "./Icon";
import { CardTitle } from "./ProfileHeader";
import { db } from "@/lib/db";
import { addDays, startOfMonth, startOfWeek, todayISO } from "@/lib/util";

type Period = { stops: number; cans: number; skipped: number };

/** Personal stats for the can crew: stops done, cans moved, streak and the last 14 days. */
export default async function CrewStatsSection({ userId }: { userId: number }) {
  const sql = await db();
  const today = todayISO();
  const rows = await sql<{ d: string; done: number; cans: number; skipped: number }[]>`
    select service_date::text as d,
      count(*) filter (where status = 'done')::int as done,
      coalesce(sum(cans) filter (where status = 'done'), 0)::int as cans,
      count(*) filter (where status = 'skipped')::int as skipped
    from services where user_id = ${userId} group by service_date order by service_date`;
  const byDay = new Map(rows.map((r) => [r.d, r]));
  const sum = (from: string): Period => rows.filter((r) => r.d >= from && r.d <= today).reduce((a, r) => ({ stops: a.stops + r.done, cans: a.cans + r.cans, skipped: a.skipped + r.skipped }), { stops: 0, cans: 0, skipped: 0 });
  const periods = { day: sum(today), week: sum(startOfWeek(today)), month: sum(startOfMonth(today)), all: sum("2000-01-01") };

  // Streak: days in a row with at least one stop done, counting back from today (or yesterday if today hasn't started).
  let streak = 0;
  let d = byDay.get(today)?.done ? today : addDays(today, -1);
  while (byDay.get(d)?.done) { streak++; d = addDays(d, -1); }

  const days = Array.from({ length: 14 }, (_, i) => {
    const day = addDays(today, i - 13);
    const r = byDay.get(day);
    return { d: day, done: r?.done || 0, skipped: r?.skipped || 0 };
  });
  const max = Math.max(1, ...days.map((x) => x.done + x.skipped));
  const best = rows.reduce((b, r) => (r.done > b.done ? r : b), { d: "", done: 0, cans: 0, skipped: 0 });
  const handled = periods.all.stops + periods.all.skipped;
  const onTime = handled ? Math.round((periods.all.stops / handled) * 100) : null;

  return (
    <section className="space-y-4 stagger">
      <div className="grid grid-cols-3 gap-2">
        <Highlight icon="truck" label="Stops this week" value={periods.week.stops} />
        <Highlight icon="sparkle" label="Best day" value={best.done} sub={best.done ? short(best.d) : "—"} />
        <Highlight icon="calendar" label="Day streak" value={streak} sub={streak === 1 ? "day" : "days"} />
      </div>

      <div className="card space-y-3">
        <CardTitle icon="truck">My stops</CardTitle>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Col label="Today" p={periods.day} />
          <Col label="This week" p={periods.week} />
          <Col label="This month" p={periods.month} />
          <Col label="All time" p={periods.all} />
        </div>
        <p className="text-xs text-[var(--muted)]">Completion: <span className="font-semibold text-[var(--text-2)]">{onTime == null ? "—" : `${onTime}%`}</span> of stops done rather than skipped, all time.</p>
      </div>

      <div className="card space-y-3">
        <CardTitle icon="bars" right={<span className="flex items-center gap-3 text-xs text-[var(--muted)]"><span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />Done</span><span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />Skipped</span></span>}>Last 14 days</CardTitle>
        <div className="flex items-end gap-1 sm:gap-1.5 h-40">
          {days.map((x, i) => (
            <div key={x.d} className="flex-1 flex flex-col items-center justify-end h-full" title={`${x.d}: ${x.done} done, ${x.skipped} skipped`}>
              <div className="text-[10px] text-[var(--accent-text)] font-bold">{x.done || ""}</div>
              <div className="w-full rounded-md overflow-hidden flex flex-col justify-end origin-bottom" style={{ height: `${((x.done + x.skipped) / max) * 100}%`, minHeight: x.done + x.skipped ? 4 : 0, animation: `grow-y 500ms var(--ease-out-quick) ${i * 25}ms both` }}>
                {x.skipped > 0 && <div className="bg-amber-500" style={{ height: `${(x.skipped / (x.done + x.skipped)) * 100}%` }} />}
                <div className="bg-[var(--accent)] flex-1" />
              </div>
              <div className={`text-[10px] mt-1 ${x.d === today ? "font-bold text-[var(--text)]" : "text-[var(--muted)]"}`}>{Number(x.d.slice(8))}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function short(d: string) {
  return new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function Highlight({ icon, label, value, sub }: { icon: string; label: string; value: number; sub?: string }) {
  return (
    <div className="card p-3 sm:p-4">
      <span className="grid place-items-center h-8 w-8 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)]"><Icon name={icon} size={16} /></span>
      <div className="mt-2 text-2xl font-bold num leading-none">{value}{sub && <span className="ml-1 text-xs font-medium text-[var(--muted)]">{sub}</span>}</div>
      <div className="mt-1 text-[11px] sm:text-xs text-[var(--muted)] leading-tight">{label}</div>
    </div>
  );
}

function Col({ label, p }: { label: string; p: Period }) {
  return (
    <div className="stat-tile p-3">
      <div className="text-xs font-medium text-[var(--muted)]">{label}</div>
      <div className="mt-1 flex items-baseline gap-1"><span className="text-2xl font-bold num">{p.stops}</span><span className="text-xs text-[var(--muted)]">stops</span></div>
      <div className="mt-2 space-y-0.5 text-xs">
        <div className="flex justify-between"><span className="text-[var(--muted)]">Cans moved</span><span className="font-semibold num text-[var(--accent-text)]">{p.cans}</span></div>
        <div className="flex justify-between"><span className="text-[var(--muted)]">Skipped</span><span className="font-medium num">{p.skipped}</span></div>
      </div>
    </div>
  );
}
