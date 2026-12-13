// LOCAL ONE-OFF: give existing zones a street line and a tight outline around their houses,
// so a hand-drawn box doesn't swallow houses on the next street. Run:
//   npx tsx --env-file=.env.local scripts/street-zone-shapes.mts "Lafayette Blvd (demo)"
import postgres from "postgres";
import streets from "../src/data/arcadia-streets.json" with { type: "json" };
import { outline, parseAddress, streetPiece } from "../src/lib/zonePlan";
type LL = [number, number];
const sql = postgres(process.env.DATABASE_URL!);
const S: Record<string, LL[][]> = {};
for (const [k, v] of Object.entries((streets as unknown as { streets: Record<string, LL[][]> }).streets)) S[k.toLowerCase()] = [...(S[k.toLowerCase()] || []), ...v];
for (const name of process.argv.slice(2)) {
  const [z] = await sql<{ id: number }[]>`select id from zones where name = ${name}`;
  if (!z) { console.log("no zone", name); continue; }
  const m = await sql<{ lat: number; lng: number; address: string }[]>`select lat, lng, address from clients where zone_id = ${z.id} and lat is not null and status <> 'cancelled'`;
  const byStreet = new Map<string, LL[]>();
  for (const c of m) { const st = parseAddress(c.address).street.toLowerCase(); byStreet.set(st, [...(byStreet.get(st) || []), [c.lat, c.lng]]); }
  const lines = [...byStreet].flatMap(([st, pts]) => streetPiece(pts, S[st]));
  await sql`update zones set polygon = ${sql.json(outline(m.map((c) => [c.lat, c.lng] as LL)))}, lines = ${sql.json(lines)} where id = ${z.id}`;
  console.log(name, m.length, "houses,", lines.length, "street line(s)");
}
await sql.end();
