import Link from "next/link";
import { db } from "@/lib/db";
import { dailyKnocks, statsPeriods, type KnockStats } from "@/lib/knocking";
import { TZ, todayISO } from "@/lib/util";
import { setKnockGoal } from "@/app/actions";
import Icon from "@/components/Icon";
import { CardTitle } from "@/components/ProfileHeader";

/**
 * Door-knocking stats shown at the top of Profile: goal, the stats grid and the 14-day chart.
 * Owners get a person switcher (Me / Everyone / each knocker) using ?u= on `basePath`.
 */
export default async function KnockStatsSection({ me, u, basePath }: { me: { id: number; role: string }; u?: string; basePath: string }) {
  const owner = me.role === "owner";
  const sql = await db();
  const today = todayISO();
  const people = owner ? await sql<{ id: number; name: string }[]>`select id, name from users where active and role in ('owner', 'knocker') order by name` : [];
  const who = owner && u === "all" ? null : owner && u ? Number(u) : me.id;
  const whoName = who == null ? "Everyone" : who === me.id ? "Me" : people.find((p) => p.id === who)?.name || "?";
  const [{ goal, doors_today }] = await sql<{ goal: number; doors_today: number }[]>`
    select (select knock_goal from users where id = ${who ?? me.id}) as goal,
      (select count(*)::int from leads where (${who}::int is null or knocked_by = ${who}::int) and (created_at at time zone ${TZ})::date = ${today}) as doors_today`;
  const [periods, days] = await Promise.all([statsPeriods(who), dailyKnocks(who, 14)]);
  const maxDoors = Math.max(1, ...days.map((d) => d.doors));
  const pct = Math.min(100, Math.round((doors_today / (goal || 30)) * 100));

  const totalSignups = days.reduce((a, d) => a + d.signups, 0);
  const best = days.reduce((b, d) => (d.signups > b.signups || (d.signups === b.signups && d.doors > b.doors) ? d : b), days[0] ?? { d: today, doors: 0, signups: 0 });
  // Days in a row (ending today or yesterday) with at least one door knocked.
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].doors > 0) streak++;
    else if (i === days.length - 1) continue;
    else break;
  }
  const R = 34, C = 2 * Math.PI * R;
  const mine = whoName === "Me";

  return (
    <section className="space-y-4 stagger">
      {owner && (
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
          {[{ id: "me", name: "Me" }, { id: "all", name: "Everyone" }, ...people.filter((p) => p.id !== me.id)].map((p) => {
            const on = (p.id === "me" && who === me.id) || (p.id === "all" && who == null) || p.id === who;
            return <Link key={p.id} href={p.id === "me" ? basePath : `${basePath}?u=${p.id}`} className={`pill py-1.5 px-3 text-sm whitespace-nowrap border ${on ? "bg-[var(--accent)] text-white border-transparent" : "bg-[var(--surface)] border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--surface-2)]"}`}>{p.name}</Link>;
          })}
        </div>
      )}

      {who != null && (
        <div className="card flex items-center gap-4 sm:gap-6">
          <div className="relative h-24 w-24 shrink-0">
            <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90" aria-hidden>
              <circle cx="40" cy="40" r={R} fill="none" stroke="var(--border)" strokeWidth="8" />
              <circle cx="40" cy="40" r={R} fill="none" stroke="var(--accent)" strokeWidth="8" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct / 100)} style={{ transition: "stroke-dashoffset 600ms var(--ease-out-quick)" }} />
            </svg>
            <div className="absolute inset-0 grid place-items-center text-center">
              <div><div className="text-xl font-bold num leading-none">{pct}%</div><div className="text-[10px] text-[var(--muted)] mt-0.5">of goal</div></div>
            </div>
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="text-sm text-[var(--muted)]">{mine ? "My" : `${whoName}'s`} goal today</div>
            <div className="text-2xl font-bold num">{doors_today} <span className="text-base font-medium text-[var(--muted)]">/ {goal} doors</span></div>
            {who === me.id && (
              <form action={setKnockGoal} className="flex gap-2 items-center">
                <input name="goal" type="number" min={1} max={500} defaultValue={goal} aria-label="Daily goal" className="input py-1.5 w-24" />
                <button className="btn-secondary py-1.5 text-sm">Set goal</button>
              </form>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        <Highlight icon="trophy" label="Signups, 14 days" value={totalSignups} />
        <Highlight icon="sparkle" label="Best day" value={best.signups} sub={best.signups ? prettyShort(best.d) : "—"} />
        <Highlight icon="calendar" label="Day streak" value={streak} sub={streak === 1 ? "day" : "days"} />
      </div>

      <div className="card space-y-3">
        <CardTitle icon="door">{mine ? "My door knocking" : whoName}</CardTitle>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Col label="Today" s={periods.day} />
          <Col label="This week" s={periods.week} />
          <Col label="This month" s={periods.month} />
          <Col label="All time" s={periods.all} />
        </div>
        <p className="text-xs text-[var(--muted)]">Answered = everyone but &quot;Nobody home&quot;. Close rate = signups ÷ answered.</p>
      </div>

      <div className="card space-y-3">
        <CardTitle icon="bars" right={<span className="flex items-center gap-3 text-xs text-[var(--muted)]"><span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent-soft)] border border-[var(--accent)]/30" />Doors</span><span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />Signups</span></span>}>Last 14 days</CardTitle>
        <div className="flex items-end gap-1 sm:gap-1.5 h-40">
          {days.map((d, i) => (
            <div key={d.d} className="flex-1 flex flex-col items-center justify-end h-full" title={`${d.d}: ${d.doors} doors, ${d.signups} signups`}>
              <div className="text-[10px] text-[var(--accent-text)] font-bold">{d.signups || ""}</div>
              <div className="w-full rounded-md relative overflow-hidden bg-[var(--accent-soft)] origin-bottom" style={{ height: `${(d.doors / maxDoors) * 100}%`, minHeight: d.doors ? 4 : 0, animation: `grow-y 500ms var(--ease-out-quick) ${i * 25}ms both` }}>
                <div className="absolute bottom-0 inset-x-0 bg-[var(--accent)]" style={{ height: d.doors ? `${(d.signups / d.doors) * 100}%` : 0 }} />
              </div>
              <div className={`text-[10px] mt-1 ${d.d === today ? "font-bold text-[var(--text)]" : "text-[var(--muted)]"}`}>{Number(d.d.slice(8))}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function prettyShort(d: string) {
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

function Col({ label, s }: { label: string; s: KnockStats }) {
  return (
    <div className="stat-tile p-3">
      <div className="text-xs font-medium text-[var(--muted)]">{label}</div>
      <div className="mt-1 flex items-baseline gap-1"><span className="text-2xl font-bold num">{s.doors}</span><span className="text-xs text-[var(--muted)]">doors</span></div>
      <div className="mt-2 space-y-0.5 text-xs">
        <div className="flex justify-between"><span className="text-[var(--muted)]">Answered</span><span className="font-medium num">{s.answered}</span></div>
        <div className="flex justify-between"><span className="text-[var(--muted)]">Signups</span><span className="font-semibold num text-[var(--accent-text)]">{s.signups}</span></div>
        <div className="flex justify-between"><span className="text-[var(--muted)]">Close rate</span><span className="font-medium num">{s.closeRate == null ? "—" : `${s.closeRate}%`}</span></div>
      </div>
    </div>
  );
}
