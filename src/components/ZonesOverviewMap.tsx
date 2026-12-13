"use client";
import { useEffect, useRef } from "react";
import type * as L from "leaflet";
import { SERVICE_CENTER, SERVICE_ZOOM } from "@/lib/util";

type Z = { id: number; name: string; color: string; polygon: [number, number][]; label: string; title?: string };
type P = { lat: number; lng: number; color: string; title: string };
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Zones on the map, each labeled with its pickup day and fill. Red dots: customers who need a zone. */
export default function ZonesOverviewMap({ zones, pins }: { zones: Z[]; pins: P[] }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: L.Map | null = null, gone = false;
    (async () => {
      const Lm = (await import("leaflet")).default;
      if (gone || !el.current) return;
      map = Lm.map(el.current, { zoomControl: false }).setView(SERVICE_CENTER, SERVICE_ZOOM);
      Lm.control.zoom({ position: "bottomright" }).addTo(map);
      Lm.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      const all: [number, number][] = [];
      zones.forEach((z) => {
        if (!z.polygon || z.polygon.length < 3) return;
        all.push(...z.polygon);
        Lm.polygon(z.polygon, { color: z.color, weight: 2, fillOpacity: 0.12 }).bindTooltip(esc(z.label), { permanent: true, direction: "center", className: "zone-label" }).bindPopup(`<b>${esc(z.title || z.name)}</b><br/>${esc(z.label)}`).addTo(map!);
      });
      pins.forEach((p) => {
        all.push([p.lat, p.lng]);
        Lm.circleMarker([p.lat, p.lng], { radius: 5, color: "#fff", weight: 1.5, fillColor: p.color, fillOpacity: 1 }).bindTooltip(esc(p.title)).addTo(map!);
      });
      if (all.length) map.fitBounds(Lm.latLngBounds(all).pad(0.15), { maxZoom: 17 });
      // Labels only when zoomed in far enough to read them without piling up.
      const labels = () => el.current?.classList.toggle("labels-off", map!.getZoom() < 15);
      map.on("zoomend", labels);
      labels();
    })();
    return () => { gone = true; map?.remove(); };
  }, [zones, pins]);
  return <div ref={el} className="h-80 md:h-96 w-full rounded-2xl border border-[var(--border)] overflow-hidden z-0" />;
}
