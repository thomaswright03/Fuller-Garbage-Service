import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { LEAD_STATUS, TZ, todayISO } from "@/lib/util";
import KnockForm from "./KnockForm";

export default async function KnockPage() {
  const me = await requireUser();
  const sql = await db();
  const today = todayISO();
  const recent = await sql<{ id: number; address: string; status: string; client_id: number | null }[]>`
    select id, address, status, client_id from leads
    where knocked_by = ${me.id} and (created_at at time zone ${TZ})::date = ${today}
    order by created_at desc limit 15`;
  const knocks = await sql`
    select id, lat, lng, address, status, client_id, name from leads
    where lat is not null order by created_at desc limit 3000`;
  const zones = await sql`select id, name, color, polygon from zones`;
  const [lastPrice] = await sql<{ weekly_price: number }[]>`select weekly_price from clients order by id desc limit 1`;
  return (
    <div className="space-y-4">
      <h1 className="h1">Log a knock</h1>
      <KnockForm today={today} knocks={knocks as never} zones={zones as never} defaultPrice={lastPrice?.weekly_price} />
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
