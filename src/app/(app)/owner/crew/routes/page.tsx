import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { streetOrder } from "@/lib/util";
import RouteOrder from "@/components/RouteOrder";

export const metadata = { title: "Routes" };
export const dynamic = "force-dynamic";

/** Per-zone walking order the crew follows. */
export default async function RoutesPage({ searchParams }: { searchParams: Promise<{ zone?: string }> }) {
  await requireOwner();
  const sql = await db();
  const zones = await sql<{ id: number; name: string; color: string; n: number; set: number }[]>`
    select z.id, z.name, z.color, (select count(*)::int from clients c where c.zone_id = z.id and c.status = 'active') as n,
      (select count(*)::int from clients c join route_positions rp on rp.client_id = c.id where c.zone_id = z.id) as set
    from zones z order by n desc, z.name`;
  const { zone } = await searchParams;
  const z = zones.find((x) => String(x.id) === zone) || zones[0];
  const rows = z ? await sql<{ id: number; name: string; address: string; garbage_day: string | null; lat: number | null; lng: number | null; pos: number | null }[]>`
    select c.id, c.name, c.address, c.garbage_day, c.lat, c.lng, rp.position as pos from clients c left join route_positions rp on rp.client_id = c.id
    where c.zone_id = ${z.id} and c.status = 'active'` : [];
  const set = rows.filter((r) => r.pos != null).sort((a, b) => a.pos! - b.pos!);
  const items = [...set, ...streetOrder(rows.filter((r) => r.pos == null))].map((r) => ({ id: r.id, name: r.name, address: r.address, garbage_day: r.garbage_day, set: r.pos != null }));
  return (
    <div className="space-y-4 max-w-3xl">
      <div><h1 className="h1">Route order</h1><p className="muted">Set the order the crew walks each zone. Drag houses, or use the arrows, then save. Without a saved order the crew walks one side of the street, then comes back down the other.</p></div>
      <div className="flex flex-wrap gap-2">
        {zones.map((x) => (
          <Link key={x.id} href={`?zone=${x.id}`} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold ${z?.id === x.id ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: x.color }} />{x.name}<span className="text-xs font-normal text-[var(--muted)]">{x.n}{x.set ? " · set" : ""}</span>
          </Link>
        ))}
      </div>
      {!z && <p className="card muted">No zones yet. Draw one on the Zones page.</p>}
      {z && items.length === 0 && <p className="card muted">No active customers in {z.name}.</p>}
      {z && items.length > 0 && <RouteOrder key={z.id} zoneId={z.id} items={items} />}
    </div>
  );
}
