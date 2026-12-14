import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import ZoneMap from "@/components/ZoneMap";
import { knockStreets } from "@/lib/knockStreets";

export const metadata = { title: "My area" };

export default async function TurfPage() {
  await requireOwner();
  const sql = await db();
  const turfs = await sql`
    select t.id, t.name, t.color, 0 as flat_rate, t.polygon, 0 as clients,
      coalesce((select array_agg(user_id) from knocker_turfs where turf_id = t.id), '{}') as employees
    from turfs t order by t.name`;
  const clients = await sql`select c.id, c.name, c.address, c.lat, c.lng, '#111827' as zone_color from clients c where c.lat is not null and c.status <> 'cancelled'`;
  const leads = await sql`select id, coalesce(name,'') as name, address, lat, lng, status from leads where lat is not null and status <> 'client' order by created_at desc limit 2000`;
  const knockers = await sql`select id, name from users where active and role in ('knocker', 'owner') order by role desc, name`;
  return (
    <div className="space-y-3">
      <h1 className="h1">Knocking turf</h1>
      <p className="muted">Draw a neighborhood and pick who knocks it. Knockers see their turf outlined on their Knock map, so two people don&apos;t hit the same street. Yellow streets are the knock streets (edit them on the Zones page).</p>
      <ZoneMap mode="turf" zones={turfs as never} clients={clients as never} leads={leads as never} employees={knockers as never} streets={await knockStreets()} />
    </div>
  );
}
