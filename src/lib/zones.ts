import { inPoly } from "./geo";
import "server-only";
import DEFAULT_BOUNDARY from "@/data/knock-boundary.json";
import { db } from "./db";
import { LatLng, distKm, pointInPolygon } from "./util";

/** Zone rules from owner Settings: most customers per zone (default 20) and widest span in miles (default 0.5). */
export async function zoneRules(): Promise<{ cap: number; maxMiles: number; minSize: number }> {
  const sql = await db();
  const rows = await sql<{ key: string; value: string }[]>`select key, value from settings where key in ('zone_cap', 'zone_max_miles', 'zone_min')`;
  const m = Object.fromEntries(rows.map((r) => [r.key, Number(r.value)]));
  return { cap: m.zone_cap > 0 ? m.zone_cap : 20, maxMiles: m.zone_max_miles > 0 ? m.zone_max_miles : 0.5, minSize: m.zone_min > 0 ? m.zone_min : 5 };
}
export async function zoneCap(): Promise<number> {
  return (await zoneRules()).cap;
}

export const miles = (a: LatLng, b: LatLng) => distKm(a, b) * 0.621371;

/** Widest straight-line distance between any two of these houses, in miles. */
export function spanMiles(pts: LatLng[]): number {
  let m = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) m = Math.max(m, miles(pts[i], pts[j]));
  return m;
}

type Member = { client_id: number; lat: number | null; lng: number | null; garbage_day: string | null };
type Z = { id: number; name: string; polygon: LatLng[]; pickup_day: string | null; members: Member[] };
async function zonesWithMembers(): Promise<Z[]> {
  const sql = await db();
  const zones = await sql<{ id: number; name: string; polygon: LatLng[]; pickup_day: string | null }[]>`select id, name, polygon, pickup_day from zones order by id`;
  const members = await sql<(Member & { zone_id: number })[]>`select id as client_id, zone_id, lat, lng, garbage_day from clients where zone_id is not null and status <> 'cancelled'`;
  return zones.map((z) => ({ ...z, members: members.filter((m) => m.zone_id === z.id) }));
}

/** Why this house can't go in this zone (cap, pickup day, span), or null if it can. */
function breaks(z: Z, house: { lat: number | null; lng: number | null; day: string | null; clientId?: number | null }, rules: { cap: number; maxMiles: number }): string | null {
  const others = z.members.filter((m) => m.client_id !== house.clientId);
  if (others.length >= rules.cap) return `Zone is full (${others.length}/${rules.cap}). Split it or pick another zone.`;
  const day = z.pickup_day || others.find((m) => m.garbage_day)?.garbage_day || null;
  if (day && house.day && day !== house.day) return `${z.name} picks up on ${day}. This customer's pickup day is ${house.day}.`;
  if (house.lat != null && house.lng != null) {
    const pts = others.filter((m) => m.lat != null && m.lng != null).map((m) => [m.lat!, m.lng!] as LatLng);
    const span = spanMiles([...pts, [house.lat, house.lng]]);
    if (span > rules.maxMiles) return `That would stretch ${z.name} to ${span.toFixed(2)} mi across (limit ${rules.maxMiles} mi).`;
  }
  return null;
}

/** Owner moving a customer into a zone by hand: the reason it's blocked, or null. */
export async function canMoveInto(zoneId: number, clientId: number, force = false, anyDay = false): Promise<string | null> {
  const sql = await db();
  const [c] = await sql<{ lat: number | null; lng: number | null; garbage_day: string | null }[]>`select lat, lng, garbage_day from clients where id = ${clientId}`;
  const z = (await zonesWithMembers()).find((x) => x.id === zoneId);
  if (!c || !z) return "That zone or customer is gone.";
  // Owner override: past the cap and the distance limit, but never onto a different pickup day.
  const rules = force ? { cap: Infinity, maxMiles: Infinity } : await zoneRules();
  return breaks(z, { lat: c.lat, lng: c.lng, day: anyDay ? null : c.garbage_day, clientId }, rules);
}

function center(z: Z): LatLng | null {
  const p = z.polygon?.length ? z.polygon : z.members.filter((m) => m.lat != null).map((m) => [m.lat!, m.lng!] as LatLng);
  if (!p.length) return null;
  return [p.reduce((a, x) => a + x[0], 0) / p.length, p.reduce((a, x) => a + x[1], 0) / p.length];
}

/**
 * The zone a customer belongs in: inside its outline, same pickup day, room under the cap, and the zone's span stays
 * under the limit. If several fit, the one whose center is nearest (first assignment only; nobody is re-placed).
 * Null means they go to the "Needs a zone" list.
 */
export async function zoneFor(lat: number | null, lng: number | null, opts: { day?: string | null; clientId?: number | null; current?: number | null } = {}): Promise<number | null> {
  if (lat == null || lng == null) return null;
  const [zones, rules] = await Promise.all([zonesWithMembers(), zoneRules()]);
  const house = { lat, lng, day: opts.day ?? null, clientId: opts.clientId };
  const ok = (z: Z) => pointInPolygon([lat, lng], z.polygon) && !breaks(z, house, rules);
  const cur = zones.find((z) => z.id === opts.current);
  if (cur && ok(cur)) return cur.id;
  const fits = zones.filter(ok);
  fits.sort((a, b) => (miles([lat, lng], center(a) ?? [lat, lng]) - miles([lat, lng], center(b) ?? [lat, lng])));
  return fits[0]?.id ?? null;
}

/**
 * After zone outlines change: place customers who have no zone yet, oldest first, where there's room.
 * A house belongs to exactly one zone (clients.zone_id) and is never moved automatically; only an owner moves it.
 */
export async function reassignAllClients() {
  const sql = await db();
  const clients = await sql<{ id: number; lat: number | null; lng: number | null; garbage_day: string | null }[]>`
    select id, lat, lng, garbage_day from clients where status <> 'cancelled' and zone_id is null order by coalesce(start_date, created_at::date), id`;
  for (const c of clients) {
    const z = await zoneFor(c.lat, c.lng, { day: c.garbage_day, clientId: c.id });
    if (z) await sql`update clients set zone_id = ${z} where id = ${c.id} and zone_id is null`;
  }
}

export async function geocode(address: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const u = new URL("https://nominatim.openstreetmap.org/search");
    u.searchParams.set("q", address);
    u.searchParams.set("format", "json");
    u.searchParams.set("limit", "1");
    u.searchParams.set("countrycodes", "us");
    const r = await fetch(u, { headers: { "User-Agent": "CurbServiceCRM/1.0", "Accept-Language": "en" }, cache: "no-store" });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j[0]) return null;
    return { lat: Number(j[0].lat), lng: Number(j[0].lon) };
  } catch {
    return null;
  }
}

/** Zones with houses but no active can crew member assigned (Status page warning). */
export async function unstaffedZoneCount(): Promise<number> {
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from zones z
    where not exists (select 1 from employee_zones ez join users u on u.id = ez.user_id where ez.zone_id = z.id and u.active)`;
  return n;
}

/** Customers with no zone yet (Step 2's stragglers), same filter as the Zones pages. Houses with no map location count too. */
export async function stragglerCount(): Promise<number> {
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from clients where zone_id is null and status <> 'cancelled' and coalesce(notes, '') not like 'demo-%' and coalesce(notes, '') <> 'zone-test'`;
  return n;
}

/** Every zone runs on one pickup day. A zone with no day set takes the day its houses share (if they all agree). */
export async function fillZoneDays(): Promise<void> {
  const sql = await db();
  await sql`update zones z set pickup_day = d.day from (
      select zone_id, min(garbage_day) as day from clients
      where zone_id is not null and status <> 'cancelled' and garbage_day is not null
      group by zone_id having count(distinct garbage_day) = 1) d
    where d.zone_id = z.id and z.pickup_day is null and d.day in ('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday')`;
}

/** The general door-knocking boundary (thick line on Assign an area); knocking areas must sit inside it. */
export async function knockBoundary(): Promise<[number, number][] | null> {
  const sql = await db();
  const [r] = await sql<{ value: string }[]>`select value from settings where key = 'knock_boundary'`;
  // Not drawn on this database yet: use the boundary Thomas drew (src/data/knock-boundary.json).
  if (!r) return DEFAULT_BOUNDARY as [number, number][];
  // An emptied boundary (from before it was locked) falls back to Thomas's drawn boundary too.
  try { const p = JSON.parse(r.value); return Array.isArray(p) && p.length >= 3 ? p : (DEFAULT_BOUNDARY as [number, number][]); } catch { return DEFAULT_BOUNDARY as [number, number][]; }
}

/** How many door-knocking pins sit inside a knocking area (an area with pins is locked). */
export async function pinsInPolygon(polygon: [number, number][]): Promise<number> {
  if (!Array.isArray(polygon) || polygon.length < 3) return 0;
  const sql = await db();
  const lats = polygon.map((p) => p[0]), lngs = polygon.map((p) => p[1]);
  const pts = await sql<{ lat: number; lng: number }[]>`select lat::float, lng::float from leads
    where lat between ${Math.min(...lats)} and ${Math.max(...lats)} and lng between ${Math.min(...lngs)} and ${Math.max(...lngs)}`;
  return pts.filter((p) => inPoly([p.lat, p.lng], polygon)).length;
}
