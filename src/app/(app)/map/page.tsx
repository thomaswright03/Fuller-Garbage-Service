import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import ZoneMap from "@/components/ZoneMap";

export const metadata = { title: "Map" };

export default async function MapPage() {
  await requireOwner();
  const sql = await db();
  const zones = await sql`
    select z.id, z.name, z.color, z.flat_rate, z.polygon,
      coalesce((select array_agg(user_id) from employee_zones where zone_id = z.id), '{}') as employees,
      (select count(*)::int from clients c where c.zone_id = z.id and c.status = 'active') as clients
    from zones z order by z.name`;
  const clients = await sql`select c.id, c.name, c.address, c.lat, c.lng, z.color as zone_color from clients c left join zones z on z.id=c.zone_id where c.lat is not null and c.status <> 'cancelled'`;
  const leads = await sql`select id, coalesce(name,'') as name, address, lat, lng, status from leads where lat is not null and status <> 'client' order by created_at desc limit 1000`;
  const employees = await sql`select id, name from users where active and role = 'employee' order by name`;
  return (
    <div className="space-y-3">
      <h1 className="h1">Zones map</h1>
      <ZoneMap zones={zones as never} clients={clients as never} leads={leads as never} employees={employees as never} />
    </div>
  );
}
