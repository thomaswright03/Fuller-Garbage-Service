"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { canMoveInto, reassignAllClients, spanMiles, zoneRules } from "@/lib/zones";
import { polygonsOverlap } from "@/lib/util";

/* Zones and route order. */

export async function saveZone(payload: { id?: number; name: string; color: string; flat_rate: number; polygon: [number, number][]; employees: number[] }) {
  await requireOwner();
  const sql = await db();
  if (!payload.name?.trim()) return { error: "Give the zone a name." };
  if (!Array.isArray(payload.polygon) || payload.polygon.length < 3) return { error: "A zone needs at least 3 corners." };
  const row = { name: payload.name.trim(), color: payload.color || "#16a34a", flat_rate: Number(payload.flat_rate) || 0, polygon: sql.json(payload.polygon) };
  let id = payload.id;
  if (id) await sql`update zones set ${sql(row)} where id=${id}`;
  else [{ id }] = await sql<{ id: number }[]>`insert into zones ${sql(row)} returning id`;
  const keep = await sql<{ user_id: number; flat_rate: number | null }[]>`select user_id, flat_rate from employee_zones where zone_id=${id!}`;
  await sql`delete from employee_zones where zone_id=${id!}`;
  for (const uid of payload.employees || []) {
    await sql`insert into employee_zones (user_id, zone_id, flat_rate) values (${uid}, ${id!}, ${keep.find((k) => k.user_id === uid)?.flat_rate ?? null})`;
  }
  // A house belongs to one zone for good: only customers with no zone get placed. Nobody is moved.
  await reassignAllClients();
  const others = await sql<{ name: string; polygon: [number, number][] }[]>`select name, polygon from zones where id <> ${id!}`;
  const hits = others.filter((o) => polygonsOverlap(payload.polygon, o.polygon || [])).map((o) => o.name);
  revalidatePath("/", "layout");
  return { ok: true, id, warning: hits.length ? `Saved, but this zone overlaps ${hits.join(", ")}. Zones shouldn't overlap. Redraw the edge so each house sits in one zone.` : undefined };
}

/** Rename or recolor a zone from the Zones pages. Houses, crew and the pickup day stay as they are. */
export async function updateZone(id: number, name: string, color: string): Promise<{ ok?: boolean; error?: string }> {
  await requireOwner();
  const nm = (name || "").trim().slice(0, 60);
  if (!nm) return { error: "Give the zone a name." };
  if (!/^#[0-9a-f]{6}$/i.test(color || "")) return { error: "Pick a color." };
  const sql = await db();
  const [dupe] = await sql<{ id: number }[]>`select id from zones where lower(name) = ${nm.toLowerCase()} and lower(color) = ${color.toLowerCase()} and id <> ${id}`;
  if (dupe) return { error: "Another zone already has that name and color. Change one so you can tell them apart." };
  await sql`update zones set name = ${nm}, color = ${color.toLowerCase()} where id = ${id}`;
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteZone(id: number) {
  await requireOwner();
  const sql = await db();
  await sql`delete from route_positions where client_id in (select id from clients where zone_id = ${id})`;
  await sql`delete from zones where id=${id}`;
  await reassignAllClients();
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Owner-set walking order for one zone. Stops not in the list fall back to the shortest path. */
export async function saveRouteOrder(zoneId: number, clientIds: number[]): Promise<{ ok?: boolean; error?: string }> {
  await requireOwner();
  const sql = await db();
  const ids = clientIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  await sql.begin(async (tx) => {
    await tx`delete from route_positions where client_id in (select id from clients where zone_id = ${zoneId})`;
    for (let i = 0; i < ids.length; i++) await tx`insert into route_positions (client_id, position) values (${ids[i]}, ${i + 1}) on conflict (client_id) do update set position = excluded.position`;
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function clearRouteOrder(zoneId: number): Promise<{ ok?: boolean }> {
  await requireOwner();
  const sql = await db();
  await sql`delete from route_positions where client_id in (select id from clients where zone_id = ${zoneId})`;
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Owner moves a customer into a zone (or out, to "Needs a zone"). Blocked if it breaks a zone rule. */
/**
 * Owner moving a house by hand. force: past the cap and distance limit (automatic zoning and signups still
 * respect them). force "day": also into a zone that runs on another day (the house then goes out on the zone's day).
 */
export async function moveClientZone(clientId: number, zoneId: number | null, force: boolean | "day" = false): Promise<{ ok?: boolean; error?: string; canForce?: boolean; dayConflict?: boolean }> {
  await requireOwner();
  const sql = await db();
  if (zoneId) {
    const why = await canMoveInto(zoneId, clientId, !!force, force === "day");
    if (why) {
      const dayOnly = !(await canMoveInto(zoneId, clientId, true, true));
      return { error: why, canForce: !(await canMoveInto(zoneId, clientId, true)), dayConflict: dayOnly };
    }
  }
  await sql`update clients set zone_id = ${zoneId} where id = ${clientId}`;
  await sql`delete from route_positions where client_id = ${clientId}`;
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Move several houses at once (owner). Each pair is house → zone (null = no zone). Stops at the first one blocked. */
export async function moveClients(moves: { id: number; zoneId: number | null }[], force: boolean | "day" = true): Promise<{ ok?: boolean; error?: string; dayConflict?: boolean; moved?: number }> {
  await requireOwner();
  let moved = 0;
  for (const m of moves.slice(0, 500)) {
    const r = await moveClientZone(m.id, m.zoneId, force);
    if (r.error) return { error: r.error, dayConflict: r.dayConflict, moved };
    moved++;
  }
  return { ok: true, moved };
}

export async function setZoneDay(zoneId: number, day: string | null): Promise<{ ok?: boolean; error?: string }> {
  await requireOwner();
  const sql = await db();
  if (!day || !["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].includes(day)) return { error: "Every zone needs a pickup day. Pick one." };
  if (day) {
    const [bad] = await sql<{ n: number }[]>`select count(*)::int as n from clients where zone_id = ${zoneId} and status <> 'cancelled' and garbage_day is distinct from ${day}`;
    if (bad.n) return { error: `${bad.n} ${bad.n === 1 ? "customer here has" : "customers here have"} a different pickup day. Move them first.` };
  }
  await sql`update zones set pickup_day = ${day} where id = ${zoneId}`;
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setZoneCrew(zoneId: number, userIds: number[]): Promise<{ ok?: boolean }> {
  await requireOwner();
  const sql = await db();
  const keep = await sql<{ user_id: number; flat_rate: number | null }[]>`select user_id, flat_rate from employee_zones where zone_id = ${zoneId}`;
  await sql`delete from employee_zones where zone_id = ${zoneId}`;
  for (const u of userIds) await sql`insert into employee_zones (user_id, zone_id, flat_rate) values (${u}, ${zoneId}, ${keep.find((k) => k.user_id === u)?.flat_rate ?? null})`;
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Split: the picked houses become a new zone (same pickup day and crew), outlined around them. */
export async function splitZone(zoneId: number, clientIds: number[], name: string): Promise<{ ok?: boolean; error?: string; id?: number }> {
  await requireOwner();
  const sql = await db();
  const ids = clientIds.map(Number).filter(Boolean);
  const nm = (name || "").trim().slice(0, 60);
  if (!nm) return { error: "Name the new zone." };
  const [z] = await sql<{ color: string; pickup_day: string | null; flat_rate: number }[]>`select color, pickup_day, flat_rate from zones where id = ${zoneId}`;
  if (!z) return { error: "That zone is gone." };
  const pts = await sql<{ lat: number; lng: number }[]>`select lat, lng from clients where id = any(${ids}) and zone_id = ${zoneId} and lat is not null`;
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from clients where zone_id = ${zoneId} and status <> 'cancelled'`;
  if (!pts.length) return { error: "Pick at least one house." };
  if (pts.length >= n) return { error: "Leave at least one house in the old zone." };
  const { minSize } = await zoneRules();
  if (pts.length < minSize || n - pts.length < minSize) return { error: `Both zones need at least ${minSize} houses (that would make ${pts.length} and ${n - pts.length}).` };
  const pad = 0.0004;
  const la = pts.map((p) => p.lat), lo = pts.map((p) => p.lng);
  const box = [[Math.max(...la) + pad, Math.min(...lo) - pad], [Math.max(...la) + pad, Math.max(...lo) + pad], [Math.min(...la) - pad, Math.max(...lo) + pad], [Math.min(...la) - pad, Math.min(...lo) - pad]];
  const colors = ["#9333ea", "#ea580c", "#0d9488", "#db2777", "#4f46e5", "#65a30d"];
  const [nz] = await sql<{ id: number }[]>`insert into zones (name, color, polygon, flat_rate, pickup_day) values (${nm}, ${colors[Math.floor(Math.random() * colors.length)]}, ${sql.json(box)}, ${z.flat_rate}, ${z.pickup_day}) returning id`;
  await sql`update clients set zone_id = ${nz.id} where id = any(${ids}) and zone_id = ${zoneId}`;
  // Reshape the old zone around the houses it kept, so the two outlines don't overlap.
  const rest = await sql<{ lat: number; lng: number }[]>`select lat, lng from clients where zone_id = ${zoneId} and lat is not null`;
  if (rest.length) {
    const rl = rest.map((p) => p.lat), rg = rest.map((p) => p.lng);
    await sql`update zones set polygon = ${sql.json([[Math.max(...rl) + pad, Math.min(...rg) - pad], [Math.max(...rl) + pad, Math.max(...rg) + pad], [Math.min(...rl) - pad, Math.max(...rg) + pad], [Math.min(...rl) - pad, Math.min(...rg) - pad]])} where id = ${zoneId}`;
  }
  await sql`delete from route_positions where client_id = any(${ids})`;
  await sql`insert into employee_zones (user_id, zone_id) select user_id, ${nz.id} from employee_zones where zone_id = ${zoneId}`;
  revalidatePath("/", "layout");
  return { ok: true, id: nz.id };
}

/** Merge zone B into A, only if the result still fits the cap, span and pickup day. */
export async function mergeZones(aId: number, bId: number): Promise<{ ok?: boolean; error?: string }> {
  await requireOwner();
  if (aId === bId) return { error: "Pick two different zones." };
  const sql = await db();
  const { cap, maxMiles } = await zoneRules();
  const zs = await sql<{ id: number; name: string; pickup_day: string | null; polygon: [number, number][] }[]>`select id, name, pickup_day, polygon from zones where id in (${aId}, ${bId})`;
  const a = zs.find((z) => z.id === aId), b = zs.find((z) => z.id === bId);
  if (!a || !b) return { error: "That zone is gone." };
  const cs = await sql<{ lat: number | null; lng: number | null; garbage_day: string | null }[]>`select lat, lng, garbage_day from clients where zone_id in (${aId}, ${bId}) and status <> 'cancelled'`;
  if (cs.length > cap) return { error: `Together they'd have ${cs.length} customers (limit ${cap}).` };
  const days = new Set(cs.map((c) => c.garbage_day).filter(Boolean));
  if (days.size > 1) return { error: "They pick up on different days, so they can't be one zone." };
  const span = spanMiles(cs.filter((c) => c.lat != null).map((c) => [c.lat!, c.lng!]));
  if (span > maxMiles) return { error: `Together they'd stretch ${span.toFixed(2)} mi across (limit ${maxMiles} mi).` };
  const all = [...(a.polygon || []), ...(b.polygon || [])];
  const la = all.map((p) => p[0]), lo = all.map((p) => p[1]);
  const box = all.length ? [[Math.max(...la), Math.min(...lo)], [Math.max(...la), Math.max(...lo)], [Math.min(...la), Math.max(...lo)], [Math.min(...la), Math.min(...lo)]] : [];
  await sql.begin(async (tx) => {
    await tx`update clients set zone_id = ${aId} where zone_id = ${bId}`;
    await tx`insert into employee_zones (user_id, zone_id) select user_id, ${aId} from employee_zones where zone_id = ${bId} on conflict do nothing`;
    await tx`update zones set polygon = ${tx.json(box)}, pickup_day = coalesce(pickup_day, ${b.pickup_day}) where id = ${aId}`;
    await tx`delete from zones where id = ${bId}`;
  });
  revalidatePath("/", "layout");
  return { ok: true };
}
