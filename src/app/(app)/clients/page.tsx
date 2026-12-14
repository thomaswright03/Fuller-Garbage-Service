import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { DAYS, money } from "@/lib/util";

export const metadata = { title: "Customers" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; zone?: string; day?: string }> }) {
  await requireOwner();
  const sp = await searchParams;
  const status = sp.status || "active";
  const sql = await db();
  const zones = await sql<{ id: number; name: string; color: string }[]>`select id, name, color from zones order by name`;
  const q = sp.q ? `%${sp.q}%` : null;
  const clients = await sql<{ id: number; name: string; address: string; garbage_day: string | null; recycling_day: string | null; monthly_price: number; cans: number; status: string; zone_name: string | null; zone_color: string | null; lat: number | null }[]>`
    select c.id, c.name, c.address, c.garbage_day, c.recycling_day, c.monthly_price, c.cans, c.status, c.lat, z.name as zone_name, z.color as zone_color
    from clients c left join zones z on z.id = c.zone_id
    where (${status} = 'all' or c.status = ${status}) and c.deleted_at is null
      and (${q}::text is null or c.name ilike ${q} or c.address ilike ${q} or c.phone ilike ${q})
      and (${sp.zone ?? null}::text is null or (${sp.zone ?? null} = 'none' and c.zone_id is null) or c.zone_id::text = ${sp.zone ?? null})
      and (${sp.day ?? null}::text is null or c.garbage_day = ${sp.day ?? null} or c.recycling_day = ${sp.day ?? null})
    order by c.name`;
  const monthly = clients.filter((c) => c.status === "active").reduce((a, c) => a + c.monthly_price, 0);
  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h1 className="h1">Customers</h1>
        <Link href="/clients/new" className="btn-primary py-2">+ Add</Link>
      </div>
      <form className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <input name="q" defaultValue={sp.q} placeholder="Search…" className="input col-span-2 sm:col-span-1" />
        <select name="status" defaultValue={status} className="input">
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="cancelled">Cancelled</option>
          <option value="all">All</option>
        </select>
        <select name="day" defaultValue={sp.day || ""} className="input">
          <option value="">Any day</option>
          {DAYS.map((d) => <option key={d}>{d}</option>)}
        </select>
        <select name="zone" defaultValue={sp.zone || ""} className="input">
          <option value="">Any zone</option>
          {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          <option value="none">No zone</option>
        </select>
        <button className="btn-secondary col-span-2 sm:col-span-4 py-2">Filter</button>
      </form>
      <p className="muted">{clients.length} clients • {money(monthly)}/month</p>
      <div className="card p-0">
        {clients.length === 0 && <p className="muted p-4">No customers match.</p>}
        <ul className="divide-y">
          {clients.map((c) => (
            <li key={c.id}>
              <Link href={`/clients/${c.id}`} className="flex justify-between gap-2 p-3">
                <div className="min-w-0">
                  <div className="font-medium truncate">{c.name}</div>
                  <div className="muted truncate">{c.address}</div>
                  <div className="text-xs text-gray-500 mt-0.5">
                    Trash {c.garbage_day || "?"}{c.recycling_day && c.recycling_day !== c.garbage_day ? ` • Recycling ${c.recycling_day}` : ""} • {c.cans} cans
                    {c.lat == null && <span className="text-red-600"> • no map pin</span>}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-semibold">{money(c.monthly_price)}<span className="muted">/mo</span></div>
                  {c.zone_name ? (
                    <span className="pill text-white" style={{ background: c.zone_color || "#666" }}>{c.zone_name}</span>
                  ) : (
                    <span className="pill bg-gray-100 text-gray-600">No zone</span>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
