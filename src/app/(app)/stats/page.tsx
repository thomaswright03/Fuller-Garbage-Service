import Link from "next/link";
import { requireKnocking } from "@/lib/auth";
import { db } from "@/lib/db";
import { dailyKnocks, leaderboard, statsPeriods, type KnockStats } from "@/lib/knocking";
import { TZ, startOfMonth, startOfWeek, todayISO } from "@/lib/util";
import { setKnockGoal } from "../../actions";

export default async function Stats({ searchParams }: { searchParams: Promise<{ u?: string; board?: string }> }) {
  const me = await requireKnocking();
  const owner = me.role === "owner";
  const sp = await searchParams;
  const sql = await db();
  const today = todayISO();
  // Owners can look at anyone (or everyone with u=all); knockers only see themselves.
  const people = owner ? await sql<{ id: number; name: string }[]>`select id, name from users where active and role in ('owner', 'knocker') order by name` : [];
  const who = owner && sp.u === "all" ? null : owner && sp.u ? Number(sp.u) : me.id;
  const whoName = who == null ? "Everyone" : who === me.id ? "Me" : people.find((p) => p.id === who)?.name || "?";
  const [{ goal, doors_today }] = await sql<{ goal: number; doors_today: number }[]>`
    select (select knock_goal from users where id = ${who ?? me.id}) as goal,
      (select count(*)::int from leads where (${who}::int is null or knocked_by = ${who}::int) and (created_at at time zone ${TZ})::date = ${today}) as doors_today`;
  const [periods, days] = await Promise.all([statsPeriods(who), dailyKnocks(who, 14)]);
  const boardFrom = sp.board === "month" ? startOfMonth(today) : sp.board === "all" ? "2000-01-01" : startOfWeek(today);
  const board = await leaderboard(boardFrom);
  const maxDoors = Math.max(1, ...days.map((d) => d.doors));
  const pct = Math.min(100, Math.round((doors_today / (goal || 30)) * 100));


  return (
    <div className="space-y-4">
      <h1 className="h1">Stats</h1>
      {owner && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {[{ id: "me", name: "Me" }, { id: "all", name: "Everyone" }, ...people.filter((p) => p.id !== me.id)].map((p) => {
            const on = (p.id === "me" && who === me.id) || (p.id === "all" && who == null) || p.id === who;
            return <Link key={p.id} href={p.id === "me" ? "/stats" : `/stats?u=${p.id}`} className={`pill py-1.5 px-3 text-sm whitespace-nowrap ${on ? "bg-green-700 text-white" : "bg-white border"}`}>{p.name}</Link>;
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
        <h2 className="h2">{whoName}</h2>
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

      <div className="card">
        <div className="flex justify-between items-baseline">
          <h2 className="h2">Leaderboard</h2>
          <div className="flex gap-1 text-sm">
            {[["week", "Week"], ["month", "Month"], ["all", "All"]].map(([v, l]) => (
              <Link key={v} href={`/stats?${new URLSearchParams({ ...(sp.u ? { u: sp.u } : {}), board: v })}`} className={`pill px-2 py-1 ${(sp.board || "week") === v ? "bg-green-700 text-white" : "bg-white border"}`}>{l}</Link>
            ))}
          </div>
        </div>
        <ol className="mt-2 divide-y">
          {board.map((b, i) => (
            <li key={b.id} className={`flex justify-between py-2 ${b.id === me.id ? "font-semibold" : ""}`}>
              <span><span className={`inline-grid place-items-center h-6 w-6 mr-2 rounded-full text-xs font-semibold num ${i === 0 ? "bg-amber-100 text-amber-800" : i === 1 ? "bg-gray-200 text-gray-700" : i === 2 ? "bg-orange-100 text-orange-800" : "text-gray-500"}`}>{i + 1}</span>{b.name}{b.id === me.id ? " (you)" : ""}</span>
              <span><span className="text-green-700">{b.signups} signups</span> <span className="muted">• {b.doors} doors</span></span>
            </li>
          ))}
          {board.length === 0 && <li className="muted py-2">No knocks yet.</li>}
        </ol>
      </div>
    </div>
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
