import Link from "next/link";
import { db } from "@/lib/db";
import { dailyKnocks, statsPeriods, type KnockStats } from "@/lib/knocking";
import { TZ, todayISO } from "@/lib/util";
import { setKnockGoal } from "@/app/actions";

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

  return (
    <section className="space-y-4">
      {owner && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {[{ id: "me", name: "Me" }, { id: "all", name: "Everyone" }, ...people.filter((p) => p.id !== me.id)].map((p) => {
            const on = (p.id === "me" && who === me.id) || (p.id === "all" && who == null) || p.id === who;
            return <Link key={p.id} href={p.id === "me" ? basePath : `${basePath}?u=${p.id}`} className={`pill py-1.5 px-3 text-sm whitespace-nowrap ${on ? "bg-green-700 text-white" : "bg-white border"}`}>{p.name}</Link>;
          })}
        </div>
      )}

      {who != null && (
        <div className="card space-y-2">
          <div className="flex justify-between text-sm font-medium">
            <span>{whoName === "Me" ? "My" : `${whoName}'s`} goal today: {doors_today} / {goal} doors</span>
            <span className="text-gray-500">{pct}%</span>
          </div>
          <div className="h-3 rounded-full bg-gray-200 overflow-hidden"><div className="h-full bg-green-600" style={{ width: `${pct}%` }} /></div>
          {who === me.id && (
            <form action={setKnockGoal} className="flex gap-2 items-center pt-1">
              <label className="text-sm text-gray-600 shrink-0">Daily goal</label>
              <input name="goal" type="number" min={1} max={500} defaultValue={goal} className="input py-2" />
              <button className="btn-secondary py-2">Set</button>
            </form>
          )}
        </div>
      )}

      <div className="card">
        <h2 className="h2">{whoName === "Me" ? "My door knocking" : whoName}</h2>
        <div className="grid grid-cols-4 gap-1 mt-3">
          <Col label="Today" s={periods.day} />
          <Col label="Week" s={periods.week} />
          <Col label="Month" s={periods.month} />
          <Col label="All time" s={periods.all} />
        </div>
        <p className="muted mt-3">Answered = everyone but &quot;Nobody home&quot;. Close rate = signups ÷ answered.</p>
      </div>

      <div className="card">
        <h2 className="h2">Last 14 days</h2>
        <div className="flex items-end gap-1 h-40 mt-3">
          {days.map((d) => (
            <div key={d.d} className="flex-1 flex flex-col items-center justify-end h-full" title={`${d.d}: ${d.doors} doors, ${d.signups} signups`}>
              <div className="text-[10px] text-green-700 font-bold">{d.signups || ""}</div>
              <div className="w-full bg-green-200 rounded-t relative" style={{ height: `${(d.doors / maxDoors) * 100}%`, minHeight: d.doors ? 4 : 0 }}>
                <div className="absolute bottom-0 inset-x-0 bg-green-700 rounded-t" style={{ height: d.doors ? `${(d.signups / d.doors) * 100}%` : 0 }} />
              </div>
              <div className="text-[10px] text-gray-500 mt-1">{Number(d.d.slice(8))}</div>
            </div>
          ))}
        </div>
        <p className="muted mt-2">Light bar = doors. Dark part and number on top = signups.</p>
      </div>
    </section>
  );
}

function Col({ label, s }: { label: string; s: KnockStats }) {
  return (
    <div className="text-center">
      <div className="muted">{label}</div>
      <div className="text-2xl font-bold">{s.doors}</div>
      <div className="text-xs text-gray-500">doors</div>
      <div className="text-sm mt-1">{s.answered} answered</div>
      <div className="text-sm font-semibold text-green-700">{s.signups} signups</div>
      <div className="text-xs text-gray-500">{s.closeRate == null ? "—" : `${s.closeRate}% close`}</div>
    </div>
  );
}
