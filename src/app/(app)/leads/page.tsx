import Link from "next/link";
import { requireKnocking } from "@/lib/auth";
import { db } from "@/lib/db";
import { LEAD_STATUS, prettyDate } from "@/lib/util";

export const metadata = { title: "Doors" };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const me = await requireKnocking();
  const { status } = await searchParams;
  const sql = await db();
  const leads = await sql<{ id: number; address: string; name: string | null; notes: string | null; status: string; follow_up_date: string | null; created_at: Date; knocker: string | null; client_id: number | null }[]>`
    select l.id, l.address, l.name, l.notes, l.status, l.follow_up_date::text, l.created_at, u.name as knocker, l.client_id
    from leads l left join users u on u.id = l.knocked_by
    where (${status ?? null}::text is null or l.status = ${status ?? null}::text)
      and (${me.role === "owner"} or l.knocked_by = ${me.id})
    order by l.created_at desc limit 300`;
  const tabs = [{ v: undefined, label: "All" }, ...Object.entries(LEAD_STATUS).map(([v, o]) => ({ v, label: o.label }))];
  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h1 className="h1">Leads</h1>
        <Link href="/knock" className="btn-primary py-2">+ Knock</Link>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map((t) => (
          <Link key={t.label} href={t.v ? `/leads?status=${t.v}` : "/leads"} className={`pill py-1.5 px-3 text-sm whitespace-nowrap ${status === t.v ? "bg-green-700 text-white" : "bg-white border"}`}>
            {t.label}
          </Link>
        ))}
      </div>
      <div className="card p-0">
        {leads.length === 0 && <p className="muted p-4">No leads yet. Go knock some doors!</p>}
        <ul className="divide-y">
          {leads.map((l) => (
            <li key={l.id}>
              <Link href={l.status === "client" && l.client_id ? `/clients/${l.client_id}` : `/leads/${l.id}`} className="flex justify-between gap-2 p-3">
                <div className="min-w-0">
                  <div className="font-medium truncate">{l.address}</div>
                  <div className="muted truncate">
                    {l.name || "No name"} • {prettyDate(l.created_at)}{me.role === "owner" && l.knocker ? ` • ${l.knocker}` : ""}
                    {l.status === "come_back" && l.follow_up_date ? ` • back ${prettyDate(l.follow_up_date)}` : ""}
                  </div>
                  {l.notes && <div className="text-sm text-gray-700 truncate">{l.notes}</div>}
                </div>
                <span className={`pill h-fit shrink-0 ${LEAD_STATUS[l.status]?.badge}`}>{LEAD_STATUS[l.status]?.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
