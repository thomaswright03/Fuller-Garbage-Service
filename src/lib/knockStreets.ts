import "server-only";
import { db } from "./db";
import type { LatLng } from "./util";
import housesFile from "@/data/arcadia-houses.json";
import streetsFile from "@/data/arcadia-streets.json";

/** The streets the team is knocking. Owners edit the list on the Zones page; it's stored in settings. */
export const DEFAULT_KNOCK_STREETS = ["E Exeter Blvd", "E Calle del Norte", "E Calle del Medio", "E Calle del Sud", "E Lafayette Blvd", "E Arcadia Ln", "E Mariposa St", "N Jokake Dr", "N 61st St", "E Rancho Dr"];

export type KnockStreet = { name: string; lines: LatLng[][] };
const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const STREETS = streetsFile.streets as unknown as Record<string, LatLng[][]>;
const HOUSES = housesFile.houses as [string, number, number][];

export async function knockStreetNames(): Promise<string[]> {
  const sql = await db();
  const [row] = await sql<{ value: string }[]>`select value from settings where key = 'knock_streets'`;
  if (!row) return DEFAULT_KNOCK_STREETS;
  try { const v = JSON.parse(row.value); return Array.isArray(v) ? v.map(String) : DEFAULT_KNOCK_STREETS; } catch { return DEFAULT_KNOCK_STREETS; }
}

/** Street lines from OpenStreetMap for the knock streets, for highlighting on maps. */
export async function knockStreets(): Promise<KnockStreet[]> {
  const names = await knockStreetNames();
  const byKey = new Map(Object.entries(STREETS).map(([k, v]) => [key(k), v]));
  return names.map((n) => ({ name: n, lines: byKey.get(key(n)) || [] })).filter((s) => s.lines.length);
}

/** Real houses (OpenStreetMap address points) on these streets. */
export function housesOn(names: string[]): [string, number, number][] {
  const want = new Set(names.map(key));
  return HOUSES.filter(([a]) => want.has(key(a.replace(/^\S+\s+/, ""))));
}
export function houseCounts(names: string[]): { name: string; houses: number }[] {
  return names.map((n) => ({ name: n, houses: housesOn([n]).length }));
}
export const allHouses = () => HOUSES;
