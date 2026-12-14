import { distKm, pointInPolygon, type LatLng } from "./util";

/**
 * "Suggest zones", street by street. Crews walk streets, so a zone is a stretch of one street
 * (or a few short neighboring stretches), never a blob across backyards.
 *  1. Per pickup day, put each street's houses in order by house number.
 *  2. Cut the street wherever there's a long gap or a major road / canal, and wherever the stretch
 *     would pass `cap` houses or `maxMiles` end to end. Each piece is a "run".
 *  3. Join short runs to the nearest run on a nearby street (same day) while the result still fits.
 *  4. Runs still under `minSize`: tuck each house into the nearest same-day zone with room, or it waits.
 * Houses inside an existing zone's outline only ever join that zone. Pure and deterministic.
 */

export type PlanPoint = { id: number; lat: number; lng: number; day: string | null; address: string };
export type FixedZone = { id: number; name: string; polygon: LatLng[]; day: string | null; members: LatLng[] };
export type PlanOpts = {
  cap: number; maxMiles: number; minSize: number; barriers: LatLng[][]; streets: Record<string, LatLng[][]>;
  /** Pay is per zone, so zones are filled to exactly `cap`: per pickup day, houses in street order cut into
   *  batches of `cap`, with one leftover zone per day. Distance becomes a goal, not a rule. */
  fill?: boolean;
  /** Stop after step 1 and return the houses still free to zone (used to hand them to OR-Tools). */
  freeOnly?: boolean;
  /** Zones worked out elsewhere (OR-Tools): house ids per zone, plus houses it left out. Skips steps 2-4. */
  preset?: { runs: number[][]; unplaced: { id: number; reason: string }[] };
};
export type PlannedZone = { key: string; name: string; day: string; ids: number[]; polygon: LatLng[]; lines: LatLng[][]; span: number; streets: string[] };
export type PlanResult = {
  zones: PlannedZone[];
  joins: { zoneId: number; zoneName: string; ids: number[] }[];
  needs: { id: number; reason: string }[];
  free?: number[];
};

const mi = (a: LatLng, b: LatLng) => distKm(a, b) * 0.621371;
const ll = (p: { lat: number; lng: number }): LatLng => [p.lat, p.lng];
const DAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const GAP_MI = 0.12; // a bigger gap between neighbors on one street starts a new run
const JOIN_MI = 0.15; // runs this close (house to house) may share a zone

export function parseAddress(address: string): { num: number; street: string } {
  const first = address.split(",")[0].trim();
  const m = first.match(/^(\d+)\s+(.+)$/);
  return m ? { num: Number(m[1]), street: m[2].replace(/\s+/g, " ") } : { num: 0, street: first };
}
const skey = (s: string) => s.toLowerCase();
/** "E Exeter Blvd" -> "Exeter Blvd" for names and labels. */
export const plainStreet = (s: string) => s.replace(/^[NSEW]\s+/, "").replace(/\b(Del|De|La|Los|Las|El)\b(?=\s)/g, (w) => w.toLowerCase()).replace(/^(\w)/, (c) => c.toUpperCase());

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
function span(pts: LatLng[]): number {
  let m = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) m = Math.max(m, mi(pts[i], pts[j]));
  return m;
}
const centroid = (pts: LatLng[]): LatLng => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];

/** Padded convex hull, used as the zone's outline for "which zone is this house in". */
export function outline(pts: LatLng[]): LatLng[] {
  const pad = 0.00025;
  const cloud = pts.flatMap(([a, b]) => [[a + pad, b - pad], [a + pad, b + pad], [a - pad, b + pad], [a - pad, b - pad]] as LatLng[]);
  const s = [...cloud].sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  const turn = (o: LatLng, a: LatLng, b: LatLng) => (a[1] - o[1]) * (b[0] - o[0]) - (a[0] - o[0]) * (b[1] - o[1]);
  const lower: LatLng[] = [], upper: LatLng[] = [];
  for (const p of s) { while (lower.length >= 2 && turn(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (const p of [...s].reverse()) { while (upper.length >= 2 && turn(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)].map(([a, b]) => [+a.toFixed(6), +b.toFixed(6)] as LatLng);
}

/** The piece of the real street (OpenStreetMap line) that runs past these houses. Falls back to a line through the houses. */
export function streetPiece(houses: LatLng[], lines: LatLng[][] | undefined): LatLng[][] {
  if (!lines?.length) return [houses];
  // Project every house onto the nearest point of the street, remembering which way and how far along.
  type Hit = { way: number; at: number };
  const proj = (p: LatLng): Hit & { d: number } => {
    let best = { way: 0, at: 0, d: Infinity };
    lines.forEach((l, w) => {
      let run = 0;
      for (let i = 1; i < l.length; i++) {
        const a = l[i - 1], b = l[i], len = mi(a, b) || 1e-9;
        const k = Math.cos((a[0] * Math.PI) / 180);
        const vx = (b[1] - a[1]) * k, vy = b[0] - a[0], px = (p[1] - a[1]) * k, py = p[0] - a[0];
        const t = Math.max(0, Math.min(1, (px * vx + py * vy) / (vx * vx + vy * vy || 1e-12)));
        const q: LatLng = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const d = mi(p, q);
        if (d < best.d) best = { way: w, at: run + len * t, d };
        run += len;
      }
    });
    return best;
  };
  const hits = houses.map(proj).filter((h) => h.d < 0.08);
  if (!hits.length) return [houses];
  const out: LatLng[][] = [];
  for (const w of [...new Set(hits.map((h) => h.way))]) {
    const ats = hits.filter((h) => h.way === w).map((h) => h.at);
    let from = Math.min(...ats) - 0.008, to = Math.max(...ats) + 0.008; // ~40 ft past the end houses
    if (to - from < 0.04) { const mid = (from + to) / 2; from = mid - 0.02; to = mid + 0.02; } // one house still shows as a short stretch
    const l = lines[w], piece: LatLng[] = [];
    let run = 0;
    for (let i = 1; i < l.length; i++) {
      const a = l[i - 1], b = l[i], len = mi(a, b) || 1e-9;
      const s0 = run, s1 = run + len;
      run = s1;
      if (s1 < from || s0 > to) continue;
      const at = (s: number): LatLng => { const t = Math.max(0, Math.min(1, (s - s0) / len)); return [+(a[0] + (b[0] - a[0]) * t).toFixed(6), +(a[1] + (b[1] - a[1]) * t).toFixed(6)]; };
      if (!piece.length) piece.push(at(Math.max(from, s0)));
      piece.push(at(Math.min(to, s1)));
    }
    if (piece.length >= 2) out.push(piece);
  }
  return out.length ? out : [houses];
}

/**
 * One walking order through all of a day's houses: each street in house-number order, then on to the
 * nearest end of the next street (same side of major roads first). Cutting it every 20 houses gives
 * batches that are next to each other on the ground.
 */
export function streetSequence<T extends { lat: number; lng: number; street: string; num: number; id: number }>(houses: T[], blocked: (a: LatLng, b: LatLng) => boolean): T[] {
  const byStreet = new Map<string, T[]>();
  for (const h of houses) byStreet.set(skey(h.street), [...(byStreet.get(skey(h.street)) || []), h]);
  const left = [...byStreet.values()].map((l) => l.sort((a, b) => a.num - b.num || a.id - b.id));
  if (!left.length) return [];
  // Start with the street whose end is farthest west, so batches sweep across the area.
  left.sort((a, b) => Math.min(a[0].lng, a[a.length - 1].lng) - Math.min(b[0].lng, b[b.length - 1].lng));
  let first = left.shift()!;
  if (first[first.length - 1].lng < first[0].lng) first = [...first].reverse();
  const out: T[] = [...first];
  while (left.length) {
    const end = out[out.length - 1];
    let best = { i: 0, rev: false, d: Infinity };
    left.forEach((l, i) => {
      for (const rev of [false, true]) {
        const start = rev ? l[l.length - 1] : l[0];
        const d = mi(ll(end), ll(start)) + (blocked(ll(end), ll(start)) ? 5 : 0);
        if (d < best.d) best = { i, rev, d };
      }
    });
    const next = left.splice(best.i, 1)[0];
    out.push(...(best.rev ? [...next].reverse() : next));
  }
  return out;
}

export function planZones(points: PlanPoint[], fixed: FixedZone[], opts: PlanOpts): PlanResult {
  const segs = segments(opts.barriers);
  const blocked = (a: LatLng, b: LatLng) => crossesAny(a, b, segs);
  const needs: PlanResult["needs"] = [];
  const joins = new Map<number, number[]>();
  const pts = [...points].sort((a, b) => a.id - b.id).map((p) => ({ ...p, ...parseAddress(p.address) }));
  type P = (typeof pts)[number];

  // 1. Houses inside an existing zone's outline can only join that zone.
  const free: P[] = [];
  const fixedLoad = fixed.map((z) => ({ ...z, members: [...z.members] }));
  for (const p of pts) {
    if (!p.day) { needs.push({ id: p.id, reason: "No pickup day on file" }); continue; }
    const z = fixedLoad.find((f) => f.polygon.length >= 3 && pointInPolygon(ll(p), f.polygon));
    if (!z) { free.push(p); continue; }
    if (z.members.length >= opts.cap) needs.push({ id: p.id, reason: `On ${plainStreet(p.street)}, inside ${z.name}, which is full` });
    else if (z.day && z.day !== p.day) needs.push({ id: p.id, reason: `Inside ${z.name}, which picks up ${z.day}` });
    else if (z.members.some((m) => mi(m, ll(p)) > opts.maxMiles)) needs.push({ id: p.id, reason: `Inside ${z.name}, but would stretch it past ${opts.maxMiles} mi` });
    else { z.members.push(ll(p)); joins.set(z.id, [...(joins.get(z.id) || []), p.id]); }
  }

  if (opts.freeOnly) return { zones: [], joins: [], needs, free: free.map((p) => p.id) };
  type Run = { day: string; members: P[] };
  let runs: Run[] = [];
  if (opts.preset) {
    const byId = new Map(free.map((p) => [p.id, p]));
    runs = opts.preset.runs.map((ids) => ids.map((id) => byId.get(id)).filter((p): p is P => !!p)).filter((m) => m.length).map((m) => ({ day: m[0].day!, members: m }));
    needs.push(...opts.preset.unplaced.filter((u) => byId.has(u.id)));
  } else if (opts.fill) {
    for (const day of [...new Set(free.map((p) => p.day!))]) {
      // Sweep across the area (west to east, or south to north if it's taller than wide) and take
      // the next 20 houses each time: compact side-by-side strips. Inside a strip, walk street by street.
      const hs = free.filter((p) => p.day === day);
      const lats = hs.map((h) => h.lat), lngs = hs.map((h) => h.lng);
      const wide = (Math.max(...lngs) - Math.min(...lngs)) * 0.83 >= Math.max(...lats) - Math.min(...lats);
      const swept = [...hs].sort((a, b) => (wide ? a.lng - b.lng : a.lat - b.lat) || a.id - b.id);
      for (let i = 0; i < swept.length; i += opts.cap) runs.push({ day, members: streetSequence(swept.slice(i, i + opts.cap), blocked) });
    }
  } else {
  // 2. Runs: one street, one day, houses in number order, cut at gaps, major roads, the cap and the distance limit.
  const byStreet = new Map<string, P[]>();
  for (const p of free) {
    const k = `${p.day}|${skey(p.street)}`;
    byStreet.set(k, [...(byStreet.get(k) || []), p]);
  }
  for (const [k, list] of [...byStreet].sort(([a], [b]) => a.localeCompare(b))) {
    const day = k.split("|")[0];
    const sorted = list.sort((a, b) => a.num - b.num || a.id - b.id);
    let cur: P[] = [];
    const flush = () => {
      if (!cur.length) return;
      const parts = Math.ceil(cur.length / opts.cap);
      const size = Math.ceil(cur.length / parts); // even pieces: 26 houses -> 13 + 13, not 20 + 6
      for (let i = 0; i < cur.length; i += size) runs.push({ day, members: cur.slice(i, i + size) });
      cur = [];
    };
    for (const p of sorted) {
      const prev = cur[cur.length - 1];
      if (prev && (mi(ll(prev), ll(p)) > GAP_MI || blocked(ll(prev), ll(p)) || mi(ll(cur[0]), ll(p)) > opts.maxMiles)) flush();
      cur.push(p);
    }
    flush();
  }

  // 3. Join runs to nearby runs (same day, close house to house, no major road between) while the zone still fits.
  const closest = (a: Run, b: Run) => {
    let best = { d: Infinity, p: [0, 0] as LatLng, q: [0, 0] as LatLng };
    for (const x of a.members) for (const y of b.members) { const d = mi(ll(x), ll(y)); if (d < best.d) best = { d, p: ll(x), q: ll(y) }; }
    return best;
  };
  const fits = (all: P[]) => all.length <= opts.cap && span(all.map(ll)) <= opts.maxMiles;
  for (let changed = true; changed; ) {
    changed = false;
    let pick: { i: number; j: number; d: number } | null = null;
    for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
      const a = runs[i], b = runs[j];
      if (a.day !== b.day || a.members.length + b.members.length > opts.cap) continue;
      const c = closest(a, b);
      // Same street first: another street counts as a bit farther away, so stretches of one street join up before mixing streets.
      const sameStreet = a.members.some((x) => b.members.some((y) => skey(x.street) === skey(y.street)));
      const score = c.d + (sameStreet ? 0 : 0.05);
      if (c.d > JOIN_MI || (pick && score >= pick.d)) continue;
      if (blocked(c.p, c.q) || !fits([...a.members, ...b.members])) continue;
      pick = { i, j, d: score };
    }
    if (pick) {
      runs[pick.i] = { day: runs[pick.i].day, members: [...runs[pick.i].members, ...runs[pick.j].members] };
      runs.splice(pick.j, 1);
      changed = true;
    }
  }

  // 4. Runs under the smallest zone size: each house goes to the nearest same-day zone with room (same street first), or waits.
  const keep = runs.filter((r) => r.members.length >= opts.minSize);
  for (const r of runs.filter((x) => x.members.length < opts.minSize)) {
    for (const p of r.members) {
      const options = keep
        .filter((h) => h.day === r.day && h.members.length < opts.cap && h.members.every((m) => mi(ll(m), ll(p)) <= opts.maxMiles))
        .map((h) => ({ h, d: Math.min(...h.members.map((m) => mi(ll(m), ll(p)))), same: h.members.some((m) => skey(m.street) === skey(p.street)) }))
        .filter((o) => o.d <= JOIN_MI * 2 && !blocked(ll(p), ll(o.h.members.reduce((a, m) => (mi(ll(m), ll(p)) < mi(ll(a), ll(p)) ? m : a)))))
        .sort((a, b) => Number(b.same) - Number(a.same) || a.d - b.d);
      if (options[0]) options[0].h.members.push(p);
      else needs.push({ id: p.id, reason: `Not enough ${r.day} customers nearby for a zone (fewer than ${opts.minSize})` });
    }
  }
  runs = keep;
  }

  // 4b. Smallest zone (fill and OR-Tools plans too): a zone under minSize borrows the nearest houses from the
  // closest same-day zone that can spare them. If there's nothing to borrow, its houses wait in Needs a zone.
  const center = (r: Run): LatLng => centroid(r.members.map(ll));
  for (const small of [...runs].sort((a, b) => a.members.length - b.members.length)) {
    if (small.members.length >= opts.minSize || !runs.includes(small)) continue;
    const donors = runs.filter((r) => r !== small && r.day === small.day && r.members.length > opts.minSize)
      .sort((a, b) => mi(center(a), center(small)) - mi(center(b), center(small)));
    for (const d of donors) {
      while (small.members.length < opts.minSize && d.members.length > opts.minSize) {
        const c = center(small);
        const k = d.members.reduce((bi, m, i) => (mi(ll(m), c) < mi(ll(d.members[bi]), c) ? i : bi), 0);
        small.members.push(d.members.splice(k, 1)[0]);
      }
      if (small.members.length >= opts.minSize) break;
    }
    if (small.members.length < opts.minSize) {
      for (const p of small.members) needs.push({ id: p.id, reason: `Only ${small.members.length} ${small.day} ${small.members.length === 1 ? "house" : "houses"} here; a zone needs at least ${opts.minSize}` });
      runs = runs.filter((r) => r !== small);
    }
  }

  // 5. Name by main street and house numbers, e.g. "Exeter Blvd 4802–5130 +1".
  runs.sort((a, b) => DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day) || centroid(a.members.map(ll))[1] - centroid(b.members.map(ll))[1]);
  const used = new Set<string>();
  const zones = runs.map((r) => {
    const streets = [...new Set(r.members.map((m) => m.street))];
    const main = streets.map((s) => ({ s, n: r.members.filter((m) => m.street === s).length })).sort((a, b) => b.n - a.n)[0].s;
    const nums = r.members.filter((m) => m.street === main).map((m) => m.num);
    let name = `${plainStreet(main)} ${Math.min(...nums)}–${Math.max(...nums)}${streets.length > 1 ? ` +${streets.length - 1}` : ""}`;
    if (used.has(name)) name = `${name} (${r.day.slice(0, 3)})`;
    used.add(name);
    const lines = streets.flatMap((s) => streetPiece(r.members.filter((m) => m.street === s).map(ll), opts.streets[skey(s)]));
    return { key: name, name, day: r.day, ids: r.members.map((m) => m.id).sort((a, b) => a - b), polygon: outline(r.members.map(ll)), lines, span: +span(r.members.map(ll)).toFixed(2), streets: streets.map(plainStreet) };
  });
  return { zones, joins: [...joins].map(([zoneId, ids]) => ({ zoneId, zoneName: fixed.find((f) => f.id === zoneId)!.name, ids })), needs };
}
