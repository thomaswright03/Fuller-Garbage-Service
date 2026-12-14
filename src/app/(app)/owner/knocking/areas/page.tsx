import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { knockStreets } from "@/lib/knockStreets";
import ZoneMap from "@/components/ZoneMap";
import { knockBoundary, pinsInPolygon } from "@/lib/zones";

export const metadata = { title: "Knocking areas" };
export const dynamic = "force-dynamic";

/** Door knocking: one map. Draw an area, name it and pick the door knockers; they see it on their Knock map. */
export default async function AssignArea() {
  await requireOwner();
  const sql = await db();
  const turfs = await sql`
    select t.id, t.name, t.color, 0 as flat_rate, t.polygon, 0 as clients,
      coalesce((select array_agg(user_id) from knocker_turfs where turf_id = t.id), '{}') as employees
    from turfs t order by t.name`;
  // Areas with pins in them are locked (changing them asks for the owner's password).
  for (const t of turfs) t.pins = await pinsInPolygon(t.polygon);
  const clients = await sql`select c.id, c.name, c.address, c.lat, c.lng, '#111827' as zone_color from clients c where c.lat is not null and c.status <> 'cancelled'`;
  const leads = await sql`select l.id, l.lat, l.lng, l.status, l.address, '' as name from leads l where l.lat is not null order by l.created_at desc limit 5000`;
  const knockers = await sql`select id, name from users where active and role in ('knocker', 'owner') order by role desc, name`;
  return (
    <div className="space-y-3">
      <div><h1 className="h1">Assign an area</h1><p className="muted">Draw knocking areas inside the general boundary (the thick line), name them and pick the door knocker. Once an area has pins in it, it&apos;s locked: changing it asks for your password. Every shape needs at least 4 corners.</p></div>
      <ZoneMap mode="turf" zones={turfs as never} clients={clients as never} leads={leads as never} employees={knockers as never} streets={await knockStreets()} boundary={await knockBoundary()} />
    </div>
  );
}
