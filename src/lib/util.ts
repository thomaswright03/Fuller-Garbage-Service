export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const PAYMENT_METHODS = ["Venmo", "Zelle", "Cash App", "Cash", "Apple Pay", "PayPal", "Check", "Other"];
export const TZ = process.env.APP_TIMEZONE || "America/Phoenix";

export const LEAD_STATUS: Record<string, { label: string; color: string; badge: string }> = {
  not_interested: { label: "Not interested", color: "#dc2626", badge: "bg-red-100 text-red-800" },
  come_back: { label: "Come back", color: "#d97706", badge: "bg-amber-100 text-amber-800" },
  interested: { label: "Interested", color: "#16a34a", badge: "bg-green-100 text-green-800" },
  client: { label: "Customer", color: "#38bdf8", badge: "bg-sky-100 text-sky-800" },
  not_home: { label: "Not home", color: "#6b7280", badge: "bg-gray-100 text-gray-700" },
  no_knock: { label: "Do not knock", color: "#111827", badge: "bg-gray-900 text-white" },
};

/** Today's date (YYYY-MM-DD) in the business time zone. */
export function todayISO(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** Door knockers are paid their royalties on this day of every month. */
export const PAYOUT_DAY = 10;

/** The next payout date (YYYY-MM-DD) on or after `today`. */
export function nextPayoutDate(today = todayISO()): string {
  const [y, m, d] = today.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  if (d <= PAYOUT_DAY) return `${y}-${pad(m)}-${pad(PAYOUT_DAY)}`;
  return m === 12 ? `${y + 1}-01-${pad(PAYOUT_DAY)}` : `${y}-${pad(m + 1)}-${pad(PAYOUT_DAY)}`;
}

export function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekdayOf(iso: string): string {
  return DAYS[new Date(iso + "T12:00:00Z").getUTCDay()];
}

export function startOfWeek(iso: string): string {
  const d = new Date(iso + "T12:00:00Z");
  return addDays(iso, -d.getUTCDay());
}

export function startOfMonth(iso: string): string {
  return iso.slice(0, 8) + "01";
}

export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(b + "T12:00:00Z").getTime() - new Date(a + "T12:00:00Z").getTime()) / 86400000);
}

export function prettyDate(iso: string | Date | null | undefined): string {
  if (!iso) return "";
  const s = typeof iso === "string" ? iso.slice(0, 10) : iso.toISOString().slice(0, 10);
  return new Date(s + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

export function isoDate(d: string | Date | null | undefined): string {
  if (!d) return "";
  return typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);
}

/** An amount rounded to the cent. Use it on anything multiplied or divided before it is shown, saved or compared. */
export function cents(n: number | null | undefined): number {
  const v = Number(n) || 0;
  return Math.round((v + Math.sign(v) * 1e-9) * 100) / 100;
}

/** Adds amounts up in whole cents, so a long list can't drift by a cent. */
export function sumMoney(xs: (number | null | undefined)[]): number {
  return xs.reduce((a: number, x) => a + Math.round(cents(x) * 100), 0) / 100;
}

export function money(n: number | null | undefined): string {
  return (Number(n) || 0).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
}

/** Weekly price -> average monthly revenue */
export const WEEKS_PER_MONTH = 52 / 12;
/** Every customer pays the same price: $25 a month. */
export const MONTHLY_PRICE = 30;

/** What the crew can report at a stop (owner Problems inbox). */
export const PROBLEM_KINDS = ["Damaged can", "Overflowing", "Cans already out", "HOA warning", "Other"] as const;
/** Skips that need a proof picture. */
export const SKIP_PHOTO_REASONS = ["Gate locked", "No access"];

export type LatLng = [number, number];

/** Service area: Arcadia, Phoenix. 5240 E Lafayette Blvd, Phoenix, AZ 85018 (US Census geocoder). Maps open here when empty. */
export const SERVICE_CENTER: LatLng = [33.495934, -111.969441];
export const SERVICE_ZOOM = 15;

export function pointInPolygon(pt: LatLng, poly: LatLng[]): boolean {
  if (!poly || poly.length < 3) return false;
  const [y, x] = pt;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i];
    const [yj, xj] = poly[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function distKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** Greedy nearest-neighbor ordering, then 2-opt cleanup. Items without coords go last. */
export function orderStops<T extends { lat: number | null; lng: number | null }>(items: T[], start?: LatLng | null): T[] {
  const withPos = items.filter((i) => i.lat != null && i.lng != null);
  const without = items.filter((i) => i.lat == null || i.lng == null);
  if (withPos.length <= 1) return [...withPos, ...without];
  const remaining = [...withPos];
  const route: T[] = [];
  let cur: LatLng = start || [remaining[0].lat!, remaining[0].lng!];
  while (remaining.length) {
    let best = 0;
    let bestD = Infinity;
    remaining.forEach((r, i) => {
      const d = distKm(cur, [r.lat!, r.lng!]);
      if (d < bestD) { bestD = d; best = i; }
    });
    const [next] = remaining.splice(best, 1);
    route.push(next);
    cur = [next.lat!, next.lng!];
  }
  // 2-opt
  const p = (t: T): LatLng => [t.lat!, t.lng!];
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 50) {
    improved = false;
    for (let i = 0; i < route.length - 2; i++) {
      for (let k = i + 1; k < route.length - 1; k++) {
        const a = i === 0 && start ? start : i === 0 ? null : p(route[i - 1]);
        if (!a) continue;
        const d1 = distKm(a, p(route[i])) + distKm(p(route[k]), p(route[k + 1]));
        const d2 = distKm(a, p(route[k])) + distKm(p(route[i]), p(route[k + 1]));
        if (d2 + 1e-9 < d1) {
          const seg = route.slice(i, k + 1).reverse();
          route.splice(i, seg.length, ...seg);
          improved = true;
        }
      }
    }
  }
  return [...route, ...without];
}

/** Google Maps directions links, split into chunks (Google allows ~9 waypoints per link). */
export function googleMapsLinks(stops: { lat: number | null; lng: number | null; address: string }[]): string[] {
  const pts = stops.map((s) => (s.lat != null && s.lng != null ? `${s.lat},${s.lng}` : s.address));
  const links: string[] = [];
  for (let i = 0; i < pts.length; i += 10) {
    const chunk = pts.slice(i, i + 10);
    const dest = chunk[chunk.length - 1];
    const way = chunk.slice(0, -1);
    const u = new URL("https://www.google.com/maps/dir/");
    u.searchParams.set("api", "1");
    u.searchParams.set("destination", dest);
    if (way.length) u.searchParams.set("waypoints", way.join("|"));
    u.searchParams.set("travelmode", "driving");
    links.push(u.toString());
  }
  return links;
}

/** Turn-by-turn directions to one stop (opens the Maps app on a phone). */
export function directionsUrl(s: { lat: number | null; lng: number | null; address: string }): string {
  const u = new URL("https://www.google.com/maps/dir/");
  u.searchParams.set("api", "1");
  u.searchParams.set("destination", s.lat != null && s.lng != null ? `${s.lat},${s.lng}` : s.address);
  u.searchParams.set("travelmode", "driving");
  return u.toString();
}

/** Current hour (0-23) in the business time zone. */
export function hourNow(): number {
  return Number(new Date().toLocaleString("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }));
}

/**
 * Curb order for a street: walk one side (odd house numbers) along the street, then come back down the other
 * side (even numbers). Houses on other streets, or without a number, follow in shortest-path order.
 */
export function streetOrder<T extends { address: string; lat: number | null; lng: number | null }>(items: T[]): T[] {
  const parsed = items.map((it) => {
    const m = it.address.match(/^(\d+)\s+([^,]+)/);
    return { it, num: m ? Number(m[1]) : null, street: m ? m[2].trim().toLowerCase() : null };
  });
  const byStreet = new Map<string, typeof parsed>();
  for (const p of parsed) if (p.street && p.num != null) byStreet.set(p.street, [...(byStreet.get(p.street) || []), p]);
  const out: T[] = [];
  const used = new Set<T>();
  // Biggest street first; each street: odd side up, even side back.
  for (const list of [...byStreet.values()].sort((a, b) => b.length - a.length)) {
    if (list.length < 3) continue;
    const odd = list.filter((p) => p.num! % 2 === 1).sort((a, b) => a.num! - b.num!);
    const even = list.filter((p) => p.num! % 2 === 0).sort((a, b) => b.num! - a.num!);
    for (const p of [...odd, ...even]) { out.push(p.it); used.add(p.it); }
  }
  return [...out, ...orderStops(items.filter((it) => !used.has(it)))];
}

/** True if two zone outlines overlap (an edge crosses, or one sits inside the other). */
export function polygonsOverlap(a: LatLng[], b: LatLng[]): boolean {
  if (a.length < 3 || b.length < 3) return false;
  const cross = (p: LatLng, q: LatLng, r: LatLng) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const hit = (p1: LatLng, p2: LatLng, p3: LatLng, p4: LatLng) => {
    const d1 = cross(p3, p4, p1), d2 = cross(p3, p4, p2), d3 = cross(p1, p2, p3), d4 = cross(p1, p2, p4);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  };
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (hit(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
  return pointInPolygon(a[0], b) || pointInPolygon(b[0], a);
}

/** Knock streets highlighted on a Leaflet map: a soft yellow band under the pins. */
export function drawKnockStreets(Lm: typeof import("leaflet"), target: import("leaflet").Map | import("leaflet").LayerGroup, streets: { name: string; lines: LatLng[][] }[] | undefined) {
  (streets || []).forEach((s) => s.lines.forEach((l) => {
    Lm.polyline(l, { color: "#facc15", weight: 9, opacity: 0.55, lineCap: "round", interactive: true }).bindTooltip(s.name.replace(/[&<>"']/g, ""), { sticky: true }).addTo(target);
  }));
}

/** Zone colors with plain names, so zones can be told apart in lists: "(Teal) Calle del Norte…". No red: red means "needs a zone". */
export const ZONE_PALETTE: [string, string][] = [
  ["Blue", "#2563eb"], ["Purple", "#9333ea"], ["Orange", "#ea580c"], ["Teal", "#0d9488"], ["Pink", "#db2777"], ["Lime", "#65a30d"],
  ["Cyan", "#0891b2"], ["Brown", "#b45309"], ["Indigo", "#4f46e5"], ["Gold", "#a16207"], ["Magenta", "#be185d"], ["Pine", "#0f766e"],
  ["Sky", "#0ea5e9"], ["Green", "#16a34a"], ["Navy", "#1e3a8a"], ["Violet", "#7c3aed"], ["Olive", "#4d7c0f"], ["Gray", "#6b7280"],
  ["Coral", "#f97316"], ["Plum", "#86198f"], ["Mint", "#10b981"], ["Slate", "#334155"], ["Tan", "#a8956b"], ["Black", "#111827"],
];

/** Plain name for a zone color: exact palette match, else the nearest one. */
export function colorName(hex: string | null | undefined): string {
  const h = (hex || "").toLowerCase();
  const hit = ZONE_PALETTE.find(([, c]) => c === h);
  if (hit) return hit[0];
  const rgb = (x: string) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16) || 0);
  const [r, g, b] = rgb(h);
  let best = ZONE_PALETTE[0][0], d = Infinity;
  for (const [n, c] of ZONE_PALETTE) { const [r2, g2, b2] = rgb(c); const e = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2; if (e < d) { d = e; best = n; } }
  return best;
}
