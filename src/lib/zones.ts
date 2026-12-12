import "server-only";
import { db } from "./db";
import { LatLng, pointInPolygon } from "./util";

export async function zoneFor(lat: number | null, lng: number | null): Promise<number | null> {
  if (lat == null || lng == null) return null;
  const sql = await db();
  const zones = await sql<{ id: number; polygon: LatLng[] }[]>`select id, polygon from zones order by id`;
  return zones.find((z) => pointInPolygon([lat, lng], z.polygon))?.id ?? null;
}

export async function reassignAllClients() {
  const sql = await db();
  const zones = await sql<{ id: number; polygon: LatLng[] }[]>`select id, polygon from zones order by id`;
  const clients = await sql<{ id: number; lat: number | null; lng: number | null; zone_id: number | null }[]>`select id, lat, lng, zone_id from clients`;
  for (const c of clients) {
    const z = c.lat != null && c.lng != null ? zones.find((zz) => pointInPolygon([c.lat!, c.lng!], zz.polygon))?.id ?? null : null;
    if (z !== c.zone_id) await sql`update clients set zone_id = ${z} where id = ${c.id}`;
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
