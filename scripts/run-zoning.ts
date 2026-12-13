// LOCAL DEMO ONLY: place the demo-zoning customers with the app's real zone rules (cap, span, pickup day,
// nearest center), oldest signup first, then explain who couldn't be placed. Run:
//   npx tsx --conditions=react-server --env-file=.env.local scripts/run-zoning.ts
import { db } from "../src/lib/db";
import { zoneFor, zoneRules, spanMiles } from "../src/lib/zones";
import { pointInPolygon, type LatLng } from "../src/lib/util";

async function main() {
  const sql = await db();
  const rules = await zoneRules();
  await sql`update clients set zone_id = null where notes = 'demo-zoning'`;
  const cs = await sql<{ id: number; lat: number; lng: number; garbage_day: string; address: string }[]>`
    select id, lat, lng, garbage_day, address from clients where notes = 'demo-zoning' order by start_date, id`;
  for (const c of cs) {
    const z = await zoneFor(c.lat, c.lng, { day: c.garbage_day, clientId: c.id });
    if (z) await sql`update clients set zone_id = ${z} where id = ${c.id}`;
  }
  // Why the rest didn't fit.
  const zones = await sql<{ id: number; name: string; polygon: LatLng[]; pickup_day: string | null }[]>`select id, name, polygon, pickup_day from zones`;
  const reasons: Record<string, number> = {};
  for (const c of await sql<{ id: number; lat: number; lng: number; garbage_day: string }[]>`select id, lat, lng, garbage_day from clients where notes = 'demo-zoning' and zone_id is null`) {
    const z = zones.find((x) => pointInPolygon([c.lat, c.lng], x.polygon));
    let why = "outside every zone";
    if (z) {
      const m = await sql<{ lat: number; lng: number }[]>`select lat, lng from clients where zone_id = ${z.id} and status <> 'cancelled'`;
      if (m.length >= rules.cap) why = "zone full";
      else if (z.pickup_day && z.pickup_day !== c.garbage_day) why = "different pickup day";
      else if (spanMiles([...m.map((p) => [p.lat, p.lng] as LatLng), [c.lat, c.lng]]) > rules.maxMiles) why = "too far apart";
    }
    reasons[why] = (reasons[why] || 0) + 1;
  }
  await sql`delete from zones z where z.notes = 'demo-zoning' and not exists (select 1 from clients c where c.zone_id = z.id)`;
  const fill = await sql`select z.name, z.pickup_day, count(c.id)::int as n from zones z left join clients c on c.zone_id = z.id and c.status <> 'cancelled' group by z.id order by n desc`;
  console.log(JSON.stringify({ placed: cs.length - Object.values(reasons).reduce((a, b) => a + b, 0), needs: reasons, zones: fill }, null, 1));
  await sql.end();
}
main();
