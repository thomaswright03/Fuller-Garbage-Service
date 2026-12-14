import { redirect } from "next/navigation";
import { requireCrew } from "@/lib/auth";
import { db } from "@/lib/db";
import { TZ, money, prettyDate, startOfWeek, todayISO } from "@/lib/util";
import { clock } from "../../../actions";
import ProfileHeader, { CardTitle } from "@/components/ProfileHeader";
import ClockFace from "@/components/ClockFace";

export const metadata = { title: "Clock" };

export default async function ClockPage() {
  const me = await requireCrew();
  if (me.pay_type !== "hourly") redirect("/crew");
  const sql = await db();
  const today = todayISO();
  const shifts = await sql<{ id: number; start_at: Date; end_at: Date | null; day: string; hours: number }[]>`
    select id, start_at, end_at, ((start_at at time zone ${TZ})::date)::text as day,
      extract(epoch from (coalesce(end_at, now()) - start_at))::float / 3600 as hours
    from time_entries where user_id=${me.id} and (start_at at time zone ${TZ})::date >= ${startOfWeek(today)}::date - 7
    order by start_at desc`;
  const open = shifts.find((s) => !s.end_at);
  const closedToday = shifts.filter((s) => s.day === today && s.end_at).reduce((a, s) => a + s.hours, 0);
  const week = shifts.filter((s) => s.day >= startOfWeek(today)).reduce((a, s) => a + s.hours, 0);
  const t = (d: Date) => new Date(d).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
  const hm = (h: number) => `${Math.floor(h)}h ${String(Math.round((h % 1) * 60)).padStart(2, "0")}m`;
  return (
    <div className="space-y-4 max-w-2xl stagger">
      <ProfileHeader me={me} icon="clock" title="Time clock" sub={`Paid ${money(me.hourly_rate)} an hour.`} />
      <div className="card flex flex-col items-center gap-4 py-8">
        <ClockFace openSince={open ? new Date(open.start_at).toISOString() : null} closedTodayHours={closedToday} />
        <form action={clock} className="w-full max-w-xs">
          <input type="hidden" name="dir" value={open ? "out" : "in"} />
          <button className={`${open ? "btn-danger" : "btn-primary"} w-full h-14 text-lg`}>{open ? "Clock out" : "Clock in"}</button>
        </form>
        <p className="muted text-center">{open ? `On the clock since ${t(open.start_at)}.` : "Clock in when you start your run."}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="stat-tile p-3"><div className="text-xs text-[var(--muted)]">This week</div><div className="text-2xl font-bold num">{hm(week)}</div></div>
        <div className="stat-tile p-3"><div className="text-xs text-[var(--muted)]">Earned this week</div><div className="text-2xl font-bold num">{money(week * me.hourly_rate)}</div></div>
      </div>
      <div className="card">
        <CardTitle icon="calendar">Recent shifts</CardTitle>
        {shifts.length === 0 ? <p className="muted mt-2">No shifts in the last two weeks.</p> : (
          <ul className="mt-2 divide-y divide-[var(--border)] text-sm">
            {shifts.map((s) => (
              <li key={s.id} className="flex justify-between gap-3 py-2.5">
                <span className="font-medium">{prettyDate(s.day)}</span>
                <span className="text-[var(--muted)]">{t(s.start_at)} – {s.end_at ? t(s.end_at) : "now"}</span>
                <span className="num font-semibold w-16 text-right">{hm(s.hours)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
