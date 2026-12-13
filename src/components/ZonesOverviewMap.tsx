"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type * as L from "leaflet";
import { SERVICE_CENTER, SERVICE_ZOOM } from "@/lib/util";

type Z = { id: number; name: string; color: string; polygon: [number, number][]; label: string; title?: string; day?: string | null; lines?: [number, number][][] | null };
type P = { lat: number; lng: number; color: string; title: string; day?: string | null };
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const DAY_COLORS: Record<string, string> = { Monday: "#64748b", Tuesday: "#2563eb", Wednesday: "#9333ea", Thursday: "#ea580c", Friday: "#16a34a", Saturday: "#be123c", Sunday: "#0891b2" };

/**
 * Zones on the map. Street zones are drawn as thick lines along their street; older drawn zones as outlines.
 * A day filter shows one pickup day at a time; on "All" zones are colored by day so neighbors don't pile up.
 */
export default function ZonesOverviewMap({ zones, pins }: { zones: Z[]; pins: P[] }) {
  const el = useRef<HTMLDivElement>(null);
  const days = useMemo(() => [...new Set(zones.map((z) => z.day).filter(Boolean) as string[])].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)), [zones]);
  const [day, setDay] = useState<string>("All");
  const shown = useMemo(() => (day === "All" ? zones : zones.filter((z) => z.day === day)), [zones, day]);
  const shownPins = useMemo(() => (day === "All" ? pins : pins.filter((p) => !p.day || p.day === day)), [pins, day]);

  useEffect(() => {
    let map: L.Map | null = null, gone = false;
    (async () => {
      const Lm = (await import("leaflet")).default;
      if (gone || !el.current) return;
      map = Lm.map(el.current, { zoomControl: false }).setView(SERVICE_CENTER, SERVICE_ZOOM);
      Lm.control.zoom({ position: "bottomright" }).addTo(map);
      Lm.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      const all: [number, number][] = [];
      shown.forEach((z) => {
        const color = day === "All" && z.day ? DAY_COLORS[z.day] || z.color : z.color;
        const pop = `<b>${esc(z.title || z.name)}</b><br/>${esc(z.label)}`;
        if (z.lines?.length) {
          z.lines.forEach((l, i) => {
            all.push(...l);
            const line = Lm.polyline(l, { color, weight: 9, opacity: 0.8, lineCap: "round" }).bindPopup(pop).addTo(map!);
            if (i === 0) line.bindTooltip(esc(z.label), { permanent: true, direction: "center", className: "zone-label" });
          });
        } else if (z.polygon?.length >= 3) {
          all.push(...z.polygon);
          Lm.polygon(z.polygon, { color, weight: 2, fillOpacity: 0.12 }).bindTooltip(esc(z.label), { permanent: true, direction: "center", className: "zone-label" }).bindPopup(pop).addTo(map!);
        }
      });
      shownPins.forEach((p) => {
        all.push([p.lat, p.lng]);
        Lm.circleMarker([p.lat, p.lng], { radius: 4.5, color: "#fff", weight: 1.5, fillColor: day === "All" && p.day && p.color !== "#dc2626" ? DAY_COLORS[p.day] || p.color : p.color, fillOpacity: 1 }).bindTooltip(esc(p.title)).addTo(map!);
      });
      if (all.length) map.fitBounds(Lm.latLngBounds(all).pad(0.12), { maxZoom: 17 });
      // Labels only when zoomed in far enough to read them without piling up.
      const labels = () => el.current?.classList.toggle("labels-off", map!.getZoom() < 15);
      map.on("zoomend", labels);
      labels();
    })();
    return () => { gone = true; map?.remove(); };
  }, [shown, shownPins, day]);

  return (
    <div className="space-y-2">
      {days.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Pickup day">
          {["All", ...days].map((d) => (
            <button key={d} type="button" role="tab" aria-selected={day === d} onClick={() => setDay(d)}
              className={`pill text-xs font-semibold ${day === d ? "bg-[var(--accent)] text-white" : "bg-[var(--surface-2,rgba(0,0,0,.05))]"}`}>
              {d !== "All" && <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: DAY_COLORS[d] }} />}
              {d === "All" ? "All days" : d.slice(0, 3)} {d !== "All" && <span className="opacity-70">{zones.filter((z) => z.day === d).length}</span>}
            </button>
          ))}
        </div>
      )}
      <div ref={el} className="h-80 md:h-[28rem] w-full rounded-2xl border border-[var(--border)] overflow-hidden z-0" />
    </div>
  );
}
