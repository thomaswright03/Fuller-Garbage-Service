"use client";
import { useEffect, useRef } from "react";
import type * as L from "leaflet";
import { LEAD_STATUS, SERVICE_CENTER, SERVICE_ZOOM, drawKnockStreets } from "@/lib/util";

type Pin = { id: number; lat: number; lng: number; status: string; address: string; who: string | null; at: string; client_id?: number | null; /** The door knocker's ring color. */ ring?: string | null; name?: string | null; notes?: string | null };
type Turf = { id: number; name: string; color: string; polygon: [number, number][] };
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Every knocked door on one map, colored by result, with turf outlines. */
export default function PinsMap({ pins, turfs, streets }: { pins: Pin[]; turfs: Turf[]; streets?: { name: string; lines: [number, number][][] }[] }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: L.Map | null = null;
    let gone = false;
    (async () => {
      const Lm = (await import("leaflet")).default;
      if (gone || !el.current) return;
      map = Lm.map(el.current, { zoomControl: false, preferCanvas: true }).setView(SERVICE_CENTER, SERVICE_ZOOM);
      Lm.control.zoom({ position: "bottomright" }).addTo(map);
      Lm.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      drawKnockStreets(Lm, map, streets);
      turfs.forEach((t) => t.polygon?.length > 2 && Lm.polygon(t.polygon, { color: t.color, weight: 2, fillOpacity: 0.06 }).bindTooltip(esc(t.name), { permanent: true, direction: "center", className: "zone-label" }).addTo(map!));
      const pts: [number, number][] = [];
      pins.forEach((p) => {
        pts.push([p.lat, p.lng]);
        // Ring in the door knocker's color, just outside the pin.
        if (p.ring) Lm.circleMarker([p.lat, p.lng], { radius: 9, color: p.ring, weight: 3, fill: false, interactive: false }).addTo(map!);
        Lm.circleMarker([p.lat, p.lng], { radius: 6, color: "#fff", weight: 1.5, fillColor: LEAD_STATUS[p.status]?.color || "#6b7280", fillOpacity: 0.95 })
          .bindPopup(`<div style="min-width:180px"><b>${esc(p.address)}</b><br/><span style="color:${LEAD_STATUS[p.status]?.color}">${esc(LEAD_STATUS[p.status]?.label || p.status)}</span><br/>${p.name ? `<span>${esc(p.name)}</span><br/>` : ""}${p.notes ? `<div style="margin:4px 0;padding:4px 8px;border-radius:8px;background:rgba(0,0,0,.06);white-space:pre-wrap">${esc(p.notes)}</div>` : ""}<small>Placed by ${esc(p.who || "someone")}<br/>${esc(p.at)}</small>${p.client_id ? `<br/><a href="/owner/customers/${p.client_id}" style="font-weight:600">Open customer ›</a>` : ""}</div>`)
          .addTo(map!);
      });
      if (pts.length) map.fitBounds(Lm.latLngBounds(pts).pad(0.1), { maxZoom: 17 });
    })();
    return () => { gone = true; map?.remove(); };
  }, [pins, turfs, streets]);
  return <div ref={el} className="h-[62dvh] min-h-80 w-full rounded-2xl border border-[var(--border)] overflow-hidden z-0" />;
}
