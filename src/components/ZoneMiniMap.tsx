"use client";
import { useEffect, useRef, useState } from "react";
import type * as L from "leaflet";

type LL = [number, number];

/**
 * Small map of one zone for its card: its street line or outline in the zone's color and its houses.
 * Only built once it scrolls into view. "View bigger" makes it tall and lets you pan and zoom.
 */
export default function ZoneMiniMap({ color, lines, polygon, houses }: { color: string; lines: LL[][] | null; polygon: LL[] | null; houses: LL[] }) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const [seen, setSeen] = useState(false);
  const [big, setBig] = useState(false);

  useEffect(() => {
    if (!el.current) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(el.current);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!seen) return;
    let map: L.Map | null = null, gone = false;
    (async () => {
      const Lm = (await import("leaflet")).default;
      if (gone || !el.current) return;
      map = Lm.map(el.current, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, preferCanvas: true });
      mapRef.current = map;
      Lm.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(map);
      const all: LL[] = [...houses];
      if (lines?.length) lines.forEach((l) => { all.push(...l); Lm.polyline(l, { color, weight: 8, opacity: 0.75, lineCap: "round" }).addTo(map!); });
      else if (polygon && polygon.length >= 3) { all.push(...polygon); Lm.polygon(polygon, { color, weight: 2, fillOpacity: 0.15 }).addTo(map); }
      houses.forEach((h) => Lm.circleMarker(h, { radius: 3.5, color: "#fff", weight: 1, fillColor: color, fillOpacity: 1 }).addTo(map!));
      if (all.length) map.fitBounds(Lm.latLngBounds(all).pad(0.15), { maxZoom: 17 });
      else map.setView([33.5, -111.96], 14);
    })();
    return () => { gone = true; map?.remove(); mapRef.current = null; };
  }, [seen, color, lines, polygon, houses]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;
    const h = big ? "enable" : "disable";
    m.dragging[h](); m.scrollWheelZoom[h](); m.touchZoom[h](); m.doubleClickZoom[h]();
    setTimeout(() => m.invalidateSize(), 220);
  }, [big]);

  return (
    <div className="relative">
      <div ref={el} className={`w-full overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-2,rgba(0,0,0,.04))] transition-[height] duration-200 ${big ? "h-96" : "h-40"} z-0`} />
      <button type="button" onClick={() => setBig(!big)} className="absolute right-2 top-2 z-[500] rounded-full bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold shadow">{big ? "Smaller" : "View bigger"}</button>
    </div>
  );
}
