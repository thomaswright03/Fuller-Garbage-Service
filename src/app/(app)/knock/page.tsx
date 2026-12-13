import Link from "next/link";
import { requireKnocking } from "@/lib/auth";
import { db } from "@/lib/db";
import { LEAD_STATUS, TZ, todayISO } from "@/lib/util";
import KnockForm from "./KnockForm";

export default async function KnockPage() {
  const me = await requireKnocking();
  const sql = await db();
  const today = todayISO();
  const recent = await sql<{ id: number; address: string; status: string; client_id: number | null }[]>`
    select id, address, status, client_id from leads
    where knocked_by = ${me.id} and (created_at at time zone ${TZ})::date = ${today}
    order by created_at desc limit 15`;
  const knocks = await sql`
    select id, lat, lng, address, status, client_id, name, case when status = 'no_knock' then notes end as notes from leads
    where lat is not null order by created_at desc limit 3000`;
  // Knockers see their own turf outlined; owners see every turf.
  const zones = me.role === "owner"
    ? await sql`select id, name, color, polygon from turfs`
    : await sql`select t.id, t.name, t.color, t.polygon from turfs t join knocker_turfs k on k.turf_id = t.id where k.user_id = ${me.id}`;
  const [{ n: doorsToday }] = await sql<{ n: number }[]>`select count(*)::int as n from leads where knocked_by = ${me.id} and (created_at at time zone ${TZ})::date = ${today}`;
  const goal = me.knock_goal || 30;
  const pct = Math.min(100, Math.round((doorsToday / goal) * 100));
  const [lastPrice] = await sql<{ monthly_price: number }[]>`select monthly_price from clients order by id desc limit 1`;
  return (
    <div className="space-y-4">
      <h1 className="h1">Log a knock</h1>
      <Link href="/stats" className="card block py-3">
        <div className="flex justify-between text-sm font-medium">
          <span>Today&apos;s goal: {doorsToday} / {goal} doors</span>
          <span className={pct >= 100 ? "text-green-700" : "text-gray-500"}>{pct >= 100 ? "Goal hit! 🎉" : `${goal - doorsToday} to go`}</span>
        </div>
        <div className="h-3 rounded-full bg-gray-200 mt-2 overflow-hidden"><div className="h-full bg-green-600 rounded-full" style={{ width: `${pct}%` }} /></div>
      </Link>
      {zones.length === 0 && me.role === "knocker" && <p className="muted">You don&apos;t have turf yet. Ask an owner to give you a neighborhood.</p>}
      <KnockForm today={today} knocks={knocks as never} zones={zones as never} defaultPrice={lastPrice?.monthly_price} />
      {recent.length > 0 && (
        <div className="card">
          <h2 className="h2">Your knocks today ({recent.length})</h2>
          <ul className="divide-y mt-2">
            {recent.map((r) => (
              <li key={r.id}>
                <Link href={r.status === "client" && !r.client_id ? `/clients/new?lead=${r.id}` : `/leads/${r.id}`} className="flex justify-between py-2 gap-2">
                  <span className="truncate">{r.address}</span>
                  <span className={`pill shrink-0 ${LEAD_STATUS[r.status]?.badge}`}>{r.status === "client" && !r.client_id ? "Finish signup" : LEAD_STATUS[r.status]?.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
