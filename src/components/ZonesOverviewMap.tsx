"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type * as L from "leaflet";
import { SERVICE_CENTER, SERVICE_ZOOM } from "@/lib/util";

type Z = { id: number; name: string; color: string; polygon: [number, number][]; label: string; title?: string; day?: string | null; lines?: [number, number][][] | null };
type P = { lat: number; lng: number; color: string; title: string; day?: string | null; id?: number; info?: string };
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const DAY_COLORS: Record<string, string> = { Monday: "#64748b", Tuesday: "#2563eb", Wednesday: "#9333ea", Thursday: "#ea580c", Friday: "#16a34a", Saturday: "#be123c", Sunday: "#0891b2" };

/**
 * Zones on the map. Street zones are drawn as thick lines along their street; older drawn zones as outlines.
 * Each zone has its own color. A day filter shows one pickup day at a time.
 */
export default function ZonesOverviewMap({ zones, pins, compact = false }: { zones: Z[]; pins: P[]; compact?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const days = useMemo(() => [...new Set(zones.map((z) => z.day).filter(Boolean) as string[])].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)), [zones]);
  const [day, setDay] = useState<string>("All");
  const shown = useMemo(() => (day === "All" ? zones : zones.filter((z) => z.day === day)), [zones, day]);
  const shownPins = useMemo(() => (day === "All" ? pins : pins.filter((p) => !p.day || p.day === day)), [pins, day]);

  useEffect(() => {
    let map: L.Map | null = null, gone = false;
    let onHover: ((e: Event) => void) | null = null, onPicked: ((e: Event) => void) | null = null, onHouseHover: ((e: Event) => void) | null = null;
    (async () => {
      const Lm = (await import("leaflet")).default;
      if (gone || !el.current) return;
      map = Lm.map(el.current, { zoomControl: false, preferCanvas: true }).setView(SERVICE_CENTER, SERVICE_ZOOM);
      Lm.control.zoom({ position: "bottomright" }).addTo(map);
      Lm.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      const all: [number, number][] = [];
      const byZone = new Map<number, { layers: L.Path[]; pts: [number, number][]; poly: boolean }>();
      const keep = (id: number, layer: L.Path, pts: [number, number][], poly: boolean) => { const e = byZone.get(id) || { layers: [], pts: [], poly }; e.layers.push(layer); e.pts.push(...pts); byZone.set(id, e); };
      shown.forEach((z) => {
        const color = z.color; // one color per zone; red dots are houses that still need a zone
        const pop = `<b>${esc(z.title || z.name)}</b><br/>${esc(z.label)}`;
        if (z.lines?.length) {
          z.lines.forEach((l, i) => {
            all.push(...l);
            const line = Lm.polyline(l, { color, weight: 9, opacity: 0.8, lineCap: "round" }).bindPopup(pop).addTo(map!);
            line.on("click", () => document.getElementById(`zone-${z.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
            keep(z.id, line, l, false);
            if (i === 0) line.bindTooltip(esc(z.label), { permanent: true, direction: "center", className: "zone-label" });
          });
        } else if (z.polygon?.length >= 3) {
          all.push(...z.polygon);
          keep(z.id, Lm.polygon(z.polygon, { color, weight: 2, fillOpacity: 0.12 }).bindTooltip(esc(z.label), { permanent: true, direction: "center", className: "zone-label" }).bindPopup(pop).addTo(map!), z.polygon, true);
        }
      });
      // House dots on top of the zones. Clickable ones (with an id) pick the house in the Move houses list.
      const dots = new Map<number, L.CircleMarker>();
      shownPins.forEach((p) => {
        all.push([p.lat, p.lng]);
        const dot = Lm.circleMarker([p.lat, p.lng], { radius: p.id ? 5 : 4.5, color: "#fff", weight: 1.5, fillColor: p.color, fillOpacity: 1 }).bindTooltip(esc(p.title)).addTo(map!);
        if (p.id) {
          dots.set(p.id, dot);
          if (p.info) dot.bindPopup(`<div style="min-width:180px">${esc(p.info).replace(/\n/g, "<br/>")}<div style="margin-top:6px;font-size:12px;opacity:.7">Picked. Use the bar at the bottom to move it.</div></div>`, { autoPan: false });
          dot.on("click", () => window.dispatchEvent(new CustomEvent("house-pick", { detail: p.id })));
        }
      });
      onPicked = (e: Event) => {
        const ids = new Set((e as CustomEvent<number[]>).detail);
        dots.forEach((d, id) => { const on = ids.has(id); d.setStyle({ color: on ? "#111827" : "#fff", weight: on ? 3 : 1.5 }); d.setRadius(on ? 8 : 5); if (on) d.bringToFront(); });
      };
      window.addEventListener("houses-picked", onPicked);
      // Hovering a house in the list pulses its dot.
      let hot: L.CircleMarker | null = null;
      onHouseHover = (e: Event) => {
        const id = (e as CustomEvent<number | null>).detail;
        if (hot) { hot.getElement()?.classList.remove("house-pulse"); hot.closeTooltip(); hot = null; }
        const d = id != null ? dots.get(id) : null;
        if (d) { hot = d; d.bringToFront(); d.openTooltip(); }
      };
      window.addEventListener("house-hover", onHouseHover);
      if (all.length) map.fitBounds(Lm.latLngBounds(all).pad(0.12), { maxZoom: 17 });
      // Labels only when zoomed in far enough to read them without piling up.
      const labels = () => el.current?.classList.toggle("labels-off", map!.getZoom() < 15);
      map.on("zoomend", labels);
      labels();

      // Zone picker hover: highlight that zone, fade the rest, show the house, and fit both in view.
      const house = Lm.layerGroup().addTo(map);
      const home = map.getBounds();
      onHover = (e: Event) => {
        const d = (e as CustomEvent<{ id: number; house: [number, number] | null } | null>).detail;
        house.clearLayers();
        el.current?.classList.toggle("zone-dim", !!d);
        byZone.forEach((v, id) => v.layers.forEach((ly) => {
          const hot = d?.id === id;
          ly.setStyle(!d ? (v.poly ? { weight: 2, opacity: 1, fillOpacity: 0.12 } : { weight: 9, opacity: 0.8 }) : hot ? (v.poly ? { weight: 5, opacity: 1, fillOpacity: 0.3 } : { weight: 14, opacity: 1 }) : (v.poly ? { weight: 1, opacity: 0.2, fillOpacity: 0.03 } : { weight: 7, opacity: 0.15 }));
          if (hot) ly.bringToFront();
          const tip = ly.getTooltip()?.getElement();
          tip?.classList.toggle("zone-hot", hot);
        }));
        if (!d) { map!.flyToBounds(home, { duration: 0.4 }); return; }
        const z = byZone.get(d.id);
        const pts: [number, number][] = [...(z?.pts || [])];
        if (d.house) {
          pts.push(d.house);
          Lm.circleMarker(d.house, { radius: 9, color: "#dc2626", weight: 3, fillColor: "#fff", fillOpacity: 1, className: "house-pulse" }).bindTooltip("This house", { permanent: true, direction: "top", offset: [0, -8] }).addTo(house);
        }
        // Keep the zone clear of the open picker if it sits over the map.
        const m = el.current!.getBoundingClientRect(), pk = document.querySelector("[role=listbox]")?.getBoundingClientRect();
        const overR = pk && pk.top < m.bottom && pk.bottom > m.top && pk.left < m.right ? Math.max(0, m.right - pk.left) : 0;
        const pad = overR > m.width * 0.7 ? 0 : overR;
        if (pts.length) map!.flyToBounds(Lm.latLngBounds(pts), { maxZoom: 17, duration: 0.4, paddingTopLeft: [40, 40], paddingBottomRight: [pad + 40, 40] });
      };
      window.addEventListener("zone-hover", onHover);
    })();
    return () => { gone = true; if (onHover) window.removeEventListener("zone-hover", onHover); if (onPicked) window.removeEventListener("houses-picked", onPicked); if (onHouseHover) window.removeEventListener("house-hover", onHouseHover); map?.remove(); };
  }, [shown, shownPins, day]);

  return (
    <div className="space-y-2">
      {days.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Pickup day">
          {["All", ...days].map((d) => (
            <button key={d} type="button" role="tab" aria-selected={day === d} onClick={() => setDay(d)}
              className={`pill text-xs font-semibold ${day === d ? "bg-[var(--accent)] text-white" : "bg-[var(--surface-2,rgba(0,0,0,.05))]"}`}>
              {d === "All" ? "All days" : d.slice(0, 3)} {d !== "All" && <span className="opacity-70">{zones.filter((z) => z.day === d).length}</span>}
            </button>
          ))}
        </div>
      )}
      <div ref={el} className={`${compact ? "h-64 md:h-72" : "h-80 md:h-[28rem]"} w-full rounded-2xl border border-[var(--border)] overflow-hidden z-0`} />
    </div>
  );
}
