"use server";
import { revalidatePath } from "next/cache";
import { execFile } from "node:child_process";
import path from "node:path";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { planZones, type FixedZone, type PlanPoint, type PlanResult } from "@/lib/zonePlan";
import { distKm, SERVICE_CENTER, ZONE_PALETTE, type LatLng } from "@/lib/util";
import { allHouses, housesOn, houseCounts, knockStreetNames } from "@/lib/knockStreets";
import { cityTrashDay } from "@/lib/cityDays";
import barriersFile from "@/data/arcadia-barriers.json";
import streetsFile from "@/data/arcadia-streets.json";

/** Test data made from this panel. 'demo-zoning' is the earlier grid test, cleared along with it. */
const TEST_TAGS = ["zone-test", "demo-zoning"];
/** Pretend door-knocking customers from the demo seeds. Only removed when the owner ticks the box. */
const DEMO_TAGS = ["demo-leaderboard", "demo-seed"];
// Distinct colors so neighboring zones are easy to tell apart. No red: red means "needs a zone".
/** Palette colors no other zone uses yet (zones about to be replaced don't count), so every zone has its own color name. */
async function freeColors(replacing: number[]): Promise<string[]> {
  const sql = await db();
  const used = new Set((await sql<{ color: string }[]>`select lower(color) as color from zones where not (id = any(${replacing}))`).map((r) => r.color));
  const free = ZONE_PALETTE.map(([, c]) => c).filter((c) => !used.has(c));
  return free.length ? free : ZONE_PALETTE.map(([, c]) => c);
}

export type TestParams = { cap: number; maxMiles: number; minSize: number; includeReal: boolean; fill?: boolean; /** Real run: every customer without a zone, saved as permanent zones. */ real?: boolean };
export type Preview = {
  zones: { name: string; day: string; color: string; polygon: LatLng[]; lines: LatLng[][]; n: number; span: number; pins: LatLng[]; streets: string[] }[];
  joins: { zoneName: string; n: number }[];
  needs: { reason: string; n: number }[];
  needPins: { lat: number; lng: number; reason: string }[];
  considered: number;
  error?: string;
  method: Method;
  runs: number[][];
  unplaced: { id: number; reason: string }[];
  seconds: number;
};
export type Method = "street" | "ortools";

const clamp = (n: number, lo: number, hi: number, d: number) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d);
const miles = (a: LatLng, b: LatLng) => distKm(a, b) * 0.621371;

/** Old made-up days (kept for houses outside the city's data). */
function pickupDay(lat: number, lng: number): string {
  const [cy, cx] = SERVICE_CENTER;
  let d = lat > cy ? (lng > cx ? "Tuesday" : "Wednesday") : lng < cx ? "Thursday" : "Friday";
  if (Math.random() < 0.12) {
    const other = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].filter((x) => x !== d);
    d = other[Math.floor(Math.random() * other.length)];
  }
  return d;
}

/** Save the knock streets list. Accepts one street per line (numbers and tabs in front are ignored). */
export async function saveKnockStreets(text: string): Promise<{ ok?: string; error?: string }> {
  await requireOwner();
  const names = [...new Set(text.split(/\r?\n|,/).map((l) => l.replace(/^[\s\d.)\t-]*(?=[NSEW]\s)/i, "").replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 100);
  if (!names.length) return { error: "Add at least one street, one per line, like E Exeter Blvd." };
  const sql = await db();
  await sql`insert into settings (key, value) values ('knock_streets', ${JSON.stringify(names)}) on conflict (key) do update set value = excluded.value`;
  const missing = houseCounts(names).filter((c) => !c.houses).map((c) => c.name);
  revalidatePath("/", "layout");
  return { ok: `Saved ${names.length} knock streets.${missing.length ? ` No houses found on: ${missing.join(", ")}. Check the spelling (like E Calle del Norte, N 61st St).` : ""}` };
}

export async function addTestCustomers(count: number, radiusMiles: number, onKnockStreets = true): Promise<{ ok?: string; error?: string }> {
  // Never on the live site: pretend customers would land in the real database.
  if (process.env.VERCEL) return { error: "Test customers are only for the computer copy, not the live site." };
  await requireOwner();
  const n = clamp(Math.round(count), 1, 1000, 100), r = clamp(radiusMiles, 0.1, 2, 1);
  const sql = await db();
  const taken = new Set((await sql<{ a: string }[]>`select lower(split_part(address, ',', 1)) as a from clients`).map((x) => x.a));
  const source = onKnockStreets ? housesOn(await knockStreetNames()) : allHouses().filter(([, lat, lng]) => miles([lat, lng], SERVICE_CENTER) <= r);
  // Only houses inside the City of Phoenix pickup areas (east of 64th St is Scottsdale, which we don't serve yet).
  const pool = source.filter(([a, lat, lng]) => !taken.has(a.toLowerCase()) && cityTrashDay(lat, lng));
  if (!pool.length) return { error: onKnockStreets ? "Every house on the knock streets already has a customer. Clear the test data or add streets." : "No more real houses left in that radius. Clear the test data or widen the radius." };
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const first = ["Alex", "Brooke", "Carmen", "Derek", "Elena", "Felix", "Gwen", "Hector", "Isla", "Jack", "Kendra", "Liam", "Marisol", "Noah", "Olivia", "Pablo", "Quinn", "Rosa", "Sam", "Tessa", "Victor", "Willa"];
  const last = ["Alvarez", "Bennett", "Castillo", "Dawson", "Ellis", "Flores", "Hughes", "Ibarra", "Keller", "Lambert", "Morales", "Nash", "Ortiz", "Porter", "Reyes", "Sloan", "Torres", "Vance", "Walsh", "Young"];
  const rnd = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
  const rows = pool.slice(0, n).map(([a, lat, lng]) => {
    const day = cityTrashDay(lat, lng) || pickupDay(lat, lng); // the city's real trash day for that house
    return { name: `${rnd(first)} ${rnd(last)}`, address: `${a}, Phoenix, AZ 85018`, lat, lng, garbage_day: day, recycling_day: day, cans: rnd([1, 2, 2, 2, 3]), notes: "zone-test", status: "active", monthly_price: 25, start_date: new Date(Date.now() - Math.floor(Math.random() * 60) * 864e5).toISOString().slice(0, 10) };
  });
  await sql`insert into clients ${sql(rows)}`;
  revalidatePath("/owner", "layout");
  return { ok: `Added ${rows.length} test customers at real houses${onKnockStreets ? " on the knock streets" : ""}${rows.length < n ? ` (only ${rows.length} houses were left)` : ""}.` };
}

/** Google OR-Tools (tools/zoning/zone.py, run with its own Python venv). Returns house ids per zone and who it left out. */
/** OR-Tools runs only where its Python setup exists (this Mac), not on Vercel. */
export async function orToolsReady(): Promise<boolean> {
  const { existsSync } = await import("node:fs");
  return existsSync(path.join(process.cwd(), "tools", "zoning", ".venv", "bin", "python"));
}

function runOrTools(input: unknown): Promise<{ zones: { day: string; ids: number[] }[]; unplaced: { id: number; reason: string }[] }> {
  const dir = path.join(process.cwd(), "tools", "zoning");
  return new Promise((resolve, reject) => {
    const child = execFile(path.join(dir, ".venv", "bin", "python"), ["-I", path.join(dir, "zone.py")], { timeout: 45000, maxBuffer: 10 * 1024 * 1024 }, (err, out, errOut) => {
      if (err) return reject(new Error(`OR-Tools didn't finish: ${errOut?.toString().slice(-300) || err.message}`));
      try { resolve(JSON.parse(out.toString())); } catch { reject(new Error("OR-Tools sent back something unreadable.")); }
    });
    child.stdin?.end(JSON.stringify(input));
  });
}

async function buildPlan(p: TestParams, method: Method = "street", preset?: Preview["runs"] | null, presetUnplaced?: Preview["unplaced"]): Promise<{ plan: PlanResult; byId: Map<number, PlanPoint>; testZoneIds: number[] }> {
  const sql = await db();
  const testZones = p.real ? [] : await sql<{ id: number }[]>`select id from zones where notes = any(${TEST_TAGS})`;
  const testZoneIds = testZones.map((z) => z.id);
  // Who gets planned: every test customer, plus (if ticked) real customers who have no zone yet.
  // Real customers already in a zone are never moved.
  const pts = await sql<PlanPoint[]>`
    select id, lat, lng, garbage_day as day, address from clients
    where status <> 'cancelled' and lat is not null
      and (${!!p.real} and zone_id is null or not ${!!p.real} and (notes = any(${TEST_TAGS}) or (${p.includeReal} and zone_id is null and coalesce(notes, '') not like 'demo-%') or zone_id = any(${testZoneIds})))`;
  const ids = pts.map((x) => x.id);
  const fixedRaw = await sql<{ id: number; name: string; polygon: LatLng[]; pickup_day: string | null }[]>`select id, name, polygon, pickup_day from zones where ${!!p.real} or coalesce(notes, '') <> all(${TEST_TAGS})`;
  const mem = await sql<{ zone_id: number; lat: number; lng: number; garbage_day: string | null }[]>`
    select zone_id, lat, lng, garbage_day from clients where zone_id is not null and status <> 'cancelled' and lat is not null and not (id = any(${ids}))`;
  const fixed: FixedZone[] = fixedRaw.map((z) => {
    const m = mem.filter((x) => x.zone_id === z.id);
    return { id: z.id, name: z.name, polygon: z.polygon || [], day: z.pickup_day || m.find((x) => x.garbage_day)?.garbage_day || null, members: m.map((x) => [x.lat, x.lng] as LatLng) };
  });
  const barriers = (barriersFile.lines as unknown as { pts: LatLng[] }[]).map((l) => l.pts);
  const streets: Record<string, LatLng[][]> = {};
  for (const [k, v] of Object.entries(streetsFile.streets as unknown as Record<string, LatLng[][]>)) streets[k.toLowerCase()] = [...(streets[k.toLowerCase()] || []), ...v];
  const base = { cap: p.cap, maxMiles: p.maxMiles, minSize: p.minSize, barriers, streets, fill: p.fill };
  let plan: PlanResult;
  if (preset) {
    plan = planZones(pts, fixed, { ...base, preset: { runs: preset, unplaced: presetUnplaced || [] } });
  } else if (method === "ortools") {
    const free = new Set(planZones(pts, fixed, { ...base, freeOnly: true }).free);
    const r = await runOrTools({ houses: pts.filter((x) => free.has(x.id)).map((x) => ({ id: x.id, lat: x.lat, lng: x.lng, day: x.day })), cap: p.cap, maxMiles: p.maxMiles, minSize: p.minSize, barriers, timeLimit: 6, fill: p.fill });
    plan = planZones(pts, fixed, { ...base, preset: { runs: r.zones.map((z) => z.ids), unplaced: r.unplaced } });
  } else plan = planZones(pts, fixed, base);
  return { plan, byId: new Map(pts.map((x) => [x.id, x])), testZoneIds };
}

const norm = (p: TestParams): TestParams => ({ cap: clamp(Math.round(p.cap), 1, 500, 20), maxMiles: clamp(p.maxMiles, 0.05, 5, 0.5), minSize: clamp(Math.round(p.minSize), 1, 50, 3), includeReal: !!p.includeReal, fill: p.fill !== false, real: !!p.real });

export async function previewZoning(params: TestParams, method: Method = "street"): Promise<Preview> {
  await requireOwner();
  const p = norm(params);
  const t0 = Date.now();
  let built;
  try { built = await buildPlan(p, method); } catch (e) { return { zones: [], joins: [], needs: [], needPins: [], considered: 0, method, runs: [], unplaced: [], seconds: 0, error: (e as Error).message }; }
  const { plan, byId } = built;
  const COLORS = await freeColors(built.testZoneIds);
  const reasons: Record<string, number> = {};
  for (const n of plan.needs) reasons[n.reason] = (reasons[n.reason] || 0) + 1;
  return {
    zones: plan.zones.map((z, i) => ({ name: z.name, day: z.day, color: COLORS[i % COLORS.length], polygon: z.polygon, lines: z.lines, streets: z.streets, n: z.ids.length, span: z.span, pins: z.ids.map((id) => [byId.get(id)!.lat, byId.get(id)!.lng] as LatLng) })),
    joins: plan.joins.map((j) => ({ zoneName: j.zoneName, n: j.ids.length })),
    needs: Object.entries(reasons).map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n),
    needPins: plan.needs.map((n) => ({ lat: byId.get(n.id)!.lat, lng: byId.get(n.id)!.lng, reason: n.reason })),
    considered: byId.size,
    method,
    runs: plan.zones.map((z) => z.ids),
    unplaced: plan.needs,
    seconds: +((Date.now() - t0) / 1000).toFixed(1),
  };
}

/** The last real "Save zones" run, kept for a day so it can be undone. */
type LastRun = { at: string; zoneIds: number[]; joins: { zoneId: number; ids: number[] }[] };
const UNDO_HOURS = 24;

/** The last saved zoning run, if it can still be undone (under a day old and its zones still exist). */
export async function lastZoning(): Promise<{ at: string; zones: number; houses: number } | null> {
  await requireOwner();
  const sql = await db();
  const [r] = await sql<{ value: string }[]>`select value from settings where key = 'last_zoning'`;
  if (!r) return null;
  let run: LastRun;
  try { run = JSON.parse(r.value); } catch { return null; }
  if (!run?.at || Date.now() - new Date(run.at).getTime() > UNDO_HOURS * 3600e3) return null;
  const zoneIds = (run.zoneIds || []).map(Number), joins = run.joins || [];
  const [{ zones }] = await sql<{ zones: number }[]>`select count(*)::int as zones from zones where id = any(${zoneIds})`;
  const [{ houses }] = await sql<{ houses: number }[]>`select count(*)::int as houses from clients where zone_id = any(${zoneIds}) and status <> 'cancelled'`;
  let joined = 0;
  for (const j of joins) joined += (await sql<{ n: number }[]>`select count(*)::int as n from clients where id = any(${j.ids.map(Number)}) and zone_id = ${Number(j.zoneId)}`)[0].n;
  if (!zones && !joined) return null;
  return { at: run.at, zones, houses: houses + joined };
}

/** Undo the last "Save zones": its new zones are removed and every house it placed goes back to needing a zone. */
export async function undoZoning(): Promise<{ ok?: string; error?: string }> {
  await requireOwner();
  const last = await lastZoning();
  if (!last) return { error: "Nothing to undo. Undo works for a day after you save zones." };
  const sql = await db();
  const [r] = await sql<{ value: string }[]>`select value from settings where key = 'last_zoning'`;
  const run = JSON.parse(r.value) as LastRun;
  const zoneIds = (run.zoneIds || []).map(Number);
  await sql.begin(async (tx) => {
    for (const j of run.joins || []) {
      const ids = j.ids.map(Number);
      await tx`delete from route_positions where client_id in (select id from clients where id = any(${ids}) and zone_id = ${Number(j.zoneId)})`;
      await tx`update clients set zone_id = null where id = any(${ids}) and zone_id = ${Number(j.zoneId)}`;
    }
    await tx`delete from route_positions where client_id in (select id from clients where zone_id = any(${zoneIds}))`;
    await tx`update clients set zone_id = null where zone_id = any(${zoneIds})`;
    await tx`delete from zones where id = any(${zoneIds})`;
    await tx`delete from settings where key = 'last_zoning'`;
  });
  revalidatePath("/", "layout");
  return { ok: `Undone. ${last.zones} ${last.zones === 1 ? "zone" : "zones"} removed and ${last.houses} ${last.houses === 1 ? "house needs" : "houses need"} a zone again.` };
}

export async function applyZoning(params: TestParams, preview?: { runs: number[][]; unplaced: { id: number; reason: string }[] } | null): Promise<{ ok?: string; error?: string }> {
  await requireOwner();
  const p = norm(params);
  const { plan, testZoneIds } = await buildPlan(p, "street", preview?.runs, preview?.unplaced);
  const COLORS = await freeColors(testZoneIds);
  // A previewed plan (OR-Tools) is checked against the rules again before it's saved.
  const bad = plan.zones.find((z) => z.ids.length > p.cap || (!p.fill && z.span > p.maxMiles + 0.005));
  if (bad) return { error: `${bad.name} breaks the rules (${bad.ids.length} houses, ${bad.span} mi). Run zoning again.` };
  const sql = await db();
  if (p.real && !plan.zones.length && !plan.joins.length) return { error: "Nothing to save: no houses could be grouped into a zone." };
  const made: number[] = [], joined: { zoneId: number; ids: number[] }[] = [];
  await sql.begin(async (tx) => {
    await tx`update clients set zone_id = null where zone_id = any(${testZoneIds})`;
    await tx`delete from zones where id = any(${testZoneIds})`;
    for (const [i, z] of plan.zones.entries()) {
      const [row] = await tx<{ id: number }[]>`insert into zones (name, color, polygon, lines, flat_rate, pickup_day, notes) values (${z.name}, ${COLORS[i % COLORS.length]}, ${tx.json(z.polygon)}, ${tx.json(z.lines)}, 0, ${z.day}, ${p.real ? null : "zone-test"}) returning id`;
      await tx`update clients set zone_id = ${row.id} where id = any(${z.ids})`;
      made.push(row.id);
    }
    for (const j of plan.joins) {
      const rows = await tx<{ id: number }[]>`update clients set zone_id = ${j.zoneId} where id = any(${j.ids}) and zone_id is null returning id`;
      if (rows.length) joined.push({ zoneId: j.zoneId, ids: rows.map((r) => r.id) });
    }
    for (const n of plan.needs) await tx`update clients set zone_id = null where id = ${n.id} and notes = any(${TEST_TAGS})`;
    // Remember a real run so it can be undone for a day.
    if (p.real) {
      const run: LastRun = { at: new Date().toISOString(), zoneIds: made, joins: joined };
      await tx`insert into settings (key, value) values ('last_zoning', ${JSON.stringify(run)}) on conflict (key) do update set value = excluded.value`;
    }
  });
  revalidatePath("/", "layout");
  if (p.real) return { ok: `Saved ${plan.zones.length} zones${plan.joins.length ? `, ${plan.joins.reduce((a, j) => a + j.ids.length, 0)} houses added to existing zones` : ""}. ${plan.needs.length} still need a zone (Step 2).` };
  return { ok: `Applied: ${plan.zones.length} test zones made, ${plan.needs.length} waiting in Needs a zone.` };
}

export async function clearTestData(alsoDemo: boolean): Promise<{ ok?: string; error?: string }> {
  await requireOwner();
  const sql = await db();
  const tags = alsoDemo ? [...TEST_TAGS, ...DEMO_TAGS] : TEST_TAGS;
  const touched = (await sql<{ zone_id: number }[]>`select distinct zone_id from clients where notes = any(${tags}) and zone_id is not null`).map((r) => r.zone_id);
  const c = await sql`delete from clients where notes = any(${tags})`;
  // Test zones, plus saved zones that only held test customers (now empty).
  const z = await sql`delete from zones where notes = any(${TEST_TAGS}) or (id = any(${touched}) and not exists (select 1 from clients where zone_id = zones.id))`;
  revalidatePath("/", "layout");
  return { ok: `Removed ${c.count} test customers and ${z.count} test zones.` };
}
