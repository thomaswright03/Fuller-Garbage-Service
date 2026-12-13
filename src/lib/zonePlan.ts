import { distKm, pointInPolygon, type LatLng } from "./util";

/**
 * "Suggest zones": groups customers into zones that follow the zone rules.
 *  - at most `cap` customers per zone
 *  - the two farthest houses at most `maxMiles` apart (straight line)
 *  - one pickup day per zone, one zone per house
 *  - zones don't straddle a major road or canal (the `barriers`)
 * Customers inside an existing zone's outline only ever join that zone (zones don't overlap).
 * Pure and deterministic: the same input always gives the same plan.
 */

export type PlanPoint = { id: number; lat: number; lng: number; day: string | null };
export type FixedZone = { id: number; name: string; polygon: LatLng[]; day: string | null; members: LatLng[] };
export type PlanOpts = { cap: number; maxMiles: number; minSize: number; barriers: LatLng[][] };
export type PlannedZone = { key: string; name: string; day: string; ids: number[]; polygon: LatLng[]; span: number };
export type PlanResult = {
  zones: PlannedZone[];
  joins: { zoneId: number; zoneName: string; ids: number[] }[];
  needs: { id: number; reason: string }[];
};

const mi = (a: LatLng, b: LatLng) => distKm(a, b) * 0.621371;
const ll = (p: PlanPoint): LatLng => [p.lat, p.lng];
const DAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type Seg = { a: LatLng; b: LatLng; minLat: number; maxLat: number; minLng: number; maxLng: number };
function segments(lines: LatLng[][]): Seg[] {
  const out: Seg[] = [];
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const a = l[i - 1], b = l[i];
    out.push({ a, b, minLat: Math.min(a[0], b[0]), maxLat: Math.max(a[0], b[0]), minLng: Math.min(a[1], b[1]), maxLng: Math.max(a[1], b[1]) });
  }
  return out;
}
const cross = (p: LatLng, q: LatLng, r: LatLng) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
function crossesAny(p: LatLng, q: LatLng, segs: Seg[]): boolean {
  const minLat = Math.min(p[0], q[0]), maxLat = Math.max(p[0], q[0]), minLng = Math.min(p[1], q[1]), maxLng = Math.max(p[1], q[1]);
  for (const s of segs) {
    if (s.maxLat < minLat || s.minLat > maxLat || s.maxLng < minLng || s.minLng > maxLng) continue;
    const d1 = cross(s.a, s.b, p), d2 = cross(s.a, s.b, q), d3 = cross(p, q, s.a), d4 = cross(p, q, s.b);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  }
  return false;
}

const centroid = (pts: LatLng[]): LatLng => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
function span(pts: LatLng[]): number {
  let m = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) m = Math.max(m, mi(pts[i], pts[j]));
  return m;
}
const fitsSpan = (members: LatLng[], p: LatLng, max: number) => members.every((m) => mi(m, p) <= max);

/** Convex hull around the houses, pushed out about 30 m so the pins sit inside the outline. */
export function outline(pts: LatLng[]): LatLng[] {
  const pad = 0.0003;
  if (pts.length < 3) {
    const la = pts.map((p) => p[0]), lg = pts.map((p) => p[1]);
    const [a, b, c, d] = [Math.max(...la) + pad, Math.min(...lg) - pad, Math.min(...la) - pad, Math.max(...lg) + pad];
    return [[a, b], [a, d], [c, d], [c, b]];
  }
  const s = [...pts].sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  const turn = (o: LatLng, a: LatLng, b: LatLng) => (a[1] - o[1]) * (b[0] - o[0]) - (a[0] - o[0]) * (b[1] - o[1]);
  const lower: LatLng[] = [], upper: LatLng[] = [];
  for (const p of s) { while (lower.length >= 2 && turn(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (const p of [...s].reverse()) { while (upper.length >= 2 && turn(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  if (hull.length < 3) return outline(pts.slice(0, 2));
  const c = centroid(hull);
  return hull.map((p) => {
    const dy = p[0] - c[0], dx = (p[1] - c[1]) * 0.83, len = Math.hypot(dy, dx) || 1;
    return [+(p[0] + (dy / len) * pad).toFixed(6), +(p[1] + (dx / len) * pad / 0.83).toFixed(6)] as LatLng;
  });
}

export function planZones(points: PlanPoint[], fixed: FixedZone[], opts: PlanOpts): PlanResult {
  const segs = segments(opts.barriers);
  const needs: PlanResult["needs"] = [];
  const joins = new Map<number, number[]>();
  const pts = [...points].sort((a, b) => a.id - b.id);

  // 1. Houses inside an existing zone's outline can only join that zone.
  const free: PlanPoint[] = [];
  const fixedLoad = fixed.map((z) => ({ ...z, members: [...z.members] }));
  for (const p of pts) {
    if (!p.day) { needs.push({ id: p.id, reason: "No pickup day on file" }); continue; }
    const z = fixedLoad.find((f) => f.polygon.length >= 3 && pointInPolygon(ll(p), f.polygon));
    if (!z) { free.push(p); continue; }
    if (z.members.length >= opts.cap) needs.push({ id: p.id, reason: `Inside ${z.name}, which is full` });
    else if (z.day && z.day !== p.day) needs.push({ id: p.id, reason: `Inside ${z.name}, which picks up ${z.day}` });
    else if (!fitsSpan(z.members, ll(p), opts.maxMiles)) needs.push({ id: p.id, reason: `Inside ${z.name}, but would stretch it past ${opts.maxMiles} mi` });
    else { z.members.push(ll(p)); joins.set(z.id, [...(joins.get(z.id) || []), p.id]); }
  }

  // 2. Per pickup day, peel compact groups off the outside edge: start at the house farthest from the middle,
  //    then keep adding the house nearest the group until it's full or nothing else fits.
  type G = { day: string; members: PlanPoint[]; seed: PlanPoint };
  const groups: G[] = [];
  const crossMemo = new Map<string, boolean>();
  const blocked = (a: PlanPoint, b: PlanPoint) => {
    const k = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
    if (!crossMemo.has(k)) crossMemo.set(k, crossesAny(ll(a), ll(b), segs));
    return crossMemo.get(k)!;
  };
  const days = [...new Set(free.map((p) => p.day!))].sort((a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b));
  for (const day of days) {
    const left = new Set(free.filter((p) => p.day === day));
    while (left.size) {
      const arr = [...left];
      const mid = centroid(arr.map(ll));
      const seed = arr.reduce((best, p) => (mi(ll(p), mid) > mi(ll(best), mid) ? p : best), arr[0]);
      const g: G = { day, members: [seed], seed };
      left.delete(seed);
      while (g.members.length < opts.cap) {
        const c = centroid(g.members.map(ll));
        let pick: PlanPoint | null = null, best = Infinity;
        for (const p of left) {
          const d = mi(ll(p), c);
          if (d >= best || d > opts.maxMiles) continue;
          if (!fitsSpan(g.members.map(ll), ll(p), opts.maxMiles) || blocked(seed, p)) continue;
          pick = p; best = d;
        }
        if (!pick) break;
        g.members.push(pick);
        left.delete(pick);
      }
      groups.push(g);
    }
  }

  // 3. Even things out: merge neighboring groups that fit together, then let houses switch to a closer group with room.
  const ok = (members: PlanPoint[]) => members.length <= opts.cap && span(members.map(ll)) <= opts.maxMiles;
  for (let changed = true; changed; ) {
    changed = false;
    groups.sort((a, b) => a.members.length - b.members.length);
    outer: for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
      const a = groups[i], b = groups[j];
      if (a.day !== b.day || a.members.length + b.members.length > opts.cap) continue;
      const all = [...a.members, ...b.members];
      if (!ok(all) || blocked(a.seed, b.seed)) continue;
      b.members = all;
      groups.splice(i, 1);
      changed = true;
      break outer;
    }
  }
  for (let round = 0; round < 3; round++) {
    for (const g of groups) for (const p of [...g.members]) {
      if (g.members.length <= 1) break;
      const own = mi(ll(p), centroid(g.members.map(ll)));
      for (const h of groups) {
        if (h === g || h.day !== g.day || h.members.length >= opts.cap) continue;
        if (mi(ll(p), centroid(h.members.map(ll))) + 0.02 >= own) continue;
        if (!fitsSpan(h.members.map(ll), ll(p), opts.maxMiles) || blocked(h.seed, p)) continue;
        g.members = g.members.filter((m) => m !== p);
        h.members.push(p);
        break;
      }
    }
  }

  // 4. Groups smaller than the minimum: try to tuck each house into a nearby group with room; otherwise it waits.
  const keep = groups.filter((g) => g.members.length >= opts.minSize);
  for (const g of groups.filter((x) => x.members.length < opts.minSize)) {
    for (const p of g.members) {
      const home = keep
        .filter((h) => h.day === g.day && h.members.length < opts.cap && fitsSpan(h.members.map(ll), ll(p), opts.maxMiles) && !blocked(h.seed, p))
        .sort((a, b) => mi(ll(p), centroid(a.members.map(ll))) - mi(ll(p), centroid(b.members.map(ll))))[0];
      if (home) home.members.push(p);
      else needs.push({ id: p.id, reason: opts.minSize > 1 ? `Fewer than ${opts.minSize} ${g.day} customers close enough for a zone` : "Couldn't fit a zone" });
    }
  }

  // 5. Name them by day, west to east.
  keep.sort((a, b) => DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day) || centroid(a.members.map(ll))[1] - centroid(b.members.map(ll))[1]);
  const count: Record<string, number> = {};
  const zones = keep.map((g) => {
    const n = (count[g.day] = (count[g.day] || 0) + 1);
    const name = `${g.day.slice(0, 3)}-${n}`;
    return { key: name, name, day: g.day, ids: g.members.map((m) => m.id).sort((a, b) => a - b), polygon: outline(g.members.map(ll)), span: +span(g.members.map(ll)).toFixed(2) };
  });
  return { zones, joins: [...joins].map(([zoneId, ids]) => ({ zoneId, zoneName: fixed.find((f) => f.id === zoneId)!.name, ids })), needs };
}
