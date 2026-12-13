import Link from "next/link";
import Icon from "@/components/Icon";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { stopsFor } from "@/lib/stops";
import { LEAD_STATUS, addDays, prettyDate, todayISO, weekdayOf, TZ, startOfWeek } from "@/lib/util";
import { clock } from "../actions";

export default async function Today() {
  const me = await requireUser();
  if (me.role === "knocker") redirect("/knock");
  const sql = await db();
  const today = todayISO();
  const [outStops, inStops] = await Promise.all([stopsFor(today, "out", me), stopsFor(today, "in", me)]);
  const followUps = await sql<{ id: number; address: string; name: string | null; follow_up_date: string; notes: string | null }[]>`
    select id, address, name, follow_up_date::text, notes from leads
    where status = 'come_back' and follow_up_date is not null and follow_up_date <= ${addDays(today, 1)}
    order by follow_up_date limit 20`;
  const [open] = await sql<{ start_at: Date }[]>`select start_at from time_entries where user_id=${me.id} and end_at is null order by start_at desc limit 1`;
  const [k] = await sql<{ today: number; week: number; clients: number }[]>`
    select count(*) filter (where (created_at at time zone ${TZ})::date = ${today})::int as today,
           count(*) filter (where (created_at at time zone ${TZ})::date >= ${startOfWeek(today)})::int as week,
           count(*) filter (where status='client' and (created_at at time zone ${TZ})::date >= ${startOfWeek(today)})::int as clients
    from leads where ${me.role === "owner"} or knocked_by = ${me.id}`;

  const outDone = outStops.filter((s) => s.done_by).length;
  const inDone = inStops.filter((s) => s.done_by).length;

  return (
    <div className="space-y-4">
      <div>
        <p className="muted">{prettyDate(today)}</p>
        <h1 className="h1">Good to see you, {me.name.split(" ")[0]}</h1>
      </div>

      {me.role !== "owner" && (me.pay_type === "hourly") && (
        <form action={clock} className="card flex items-center justify-between gap-3">
          <div>
            <div className="font-semibold">{open ? "You're on the clock" : "Off the clock"}</div>
            {open && <div className="muted">Since {new Date(open.start_at).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" })}</div>}
          </div>
          <input type="hidden" name="dir" value={open ? "out" : "in"} />
          <button className={open ? "btn-danger" : "btn-primary"}>{open ? "Clock out" : "Clock in"}</button>
        </form>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Link href={`/route?date=${today}&kind=out`} className="card block hover:border-green-600">
          <div className="text-sm text-gray-500">Tonight • pickup is {weekdayOf(addDays(today, 1))}</div>
          <div className="text-lg font-semibold mt-1 flex items-center gap-2"><Icon name="arrowDown" size={18} className="text-[var(--muted)]" />Cans to the curb</div>
          <div className="mt-2 text-3xl font-bold text-green-700">{outDone}/{outStops.length}</div>
          <div className="muted">houses done</div>
        </Link>
        <Link href={`/route?date=${today}&kind=in`} className="card block hover:border-green-600">
          <div className="text-sm text-gray-500">Today • after pickup</div>
          <div className="text-lg font-semibold mt-1 flex items-center gap-2"><Icon name="arrowUp" size={18} className="text-[var(--muted)]" />Cans back up</div>
          <div className="mt-2 text-3xl font-bold text-green-700">{inDone}/{inStops.length}</div>
          <div className="muted">houses done</div>
        </Link>
      </div>

      <Link href="/knock" className="btn-primary w-full"><Icon name="door" size={18} />Log a door knock</Link>

      <div className="card">
        <div className="flex justify-between items-baseline">
          <h2 className="h2">Door knocking</h2>
          {me.role === "owner" && <Link href="/results" className="text-green-700 text-sm font-semibold">Results →</Link>}
        </div>
        <div className="grid grid-cols-3 text-center mt-3">
          <div><div className="text-2xl font-bold">{k.today}</div><div className="muted">today</div></div>
          <div><div className="text-2xl font-bold">{k.week}</div><div className="muted">this week</div></div>
          <div><div className="text-2xl font-bold text-green-700">{k.clients}</div><div className="muted">new clients</div></div>
        </div>
      </div>

      <div className="card">
        <h2 className="h2">Come-backs due</h2>
        {followUps.length === 0 ? (
          <p className="muted mt-2">Nobody to revisit right now.</p>
        ) : (
          <ul className="divide-y mt-2">
            {followUps.map((f) => (
              <li key={f.id}>
                <Link href={`/leads/${f.id}`} className="flex justify-between py-3 gap-2">
                  <div>
                    <div className="font-medium">{f.address}</div>
                    <div className="muted">{f.name || "No name"}{f.notes ? ` • ${f.notes}` : ""}</div>
                  </div>
                  <span className={`pill h-fit ${LEAD_STATUS.come_back.badge}`}>{prettyDate(f.follow_up_date)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
