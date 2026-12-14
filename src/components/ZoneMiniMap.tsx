"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type * as L from "leaflet";

type LL = [number, number];
type Props = { color: string; lines: LL[][] | null; polygon: LL[] | null; houses: LL[]; name?: string };

/** Draw one zone on a map element: street line or outline in its color, house dots, fit to it. */
async function drawZone(node: HTMLElement, { color, lines, polygon, houses }: Props, interactive: boolean): Promise<L.Map> {
  const Lm = (await import("leaflet")).default;
  const map = Lm.map(node, interactive
    ? { zoomControl: true, attributionControl: true }
    : { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false });
  Lm.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
  const all: LL[] = [...houses];
  if (lines?.length) lines.forEach((l) => { all.push(...l); Lm.polyline(l, { color, weight: interactive ? 10 : 8, opacity: 0.75, lineCap: "round" }).addTo(map); });
  else if (polygon && polygon.length >= 3) { all.push(...polygon); Lm.polygon(polygon, { color, weight: 2, fillOpacity: 0.15 }).addTo(map); }
  houses.forEach((h) => Lm.circleMarker(h, { radius: interactive ? 5 : 3.5, color: "#fff", weight: 1.5, fillColor: color, fillOpacity: 1 }).addTo(map));
  const fit = () => { if (all.length) map.fitBounds(Lm.latLngBounds(all).pad(0.15), { maxZoom: 17 }); else map.setView([33.5, -111.96], 14); };
  fit();
  // The sheet may still be settling its size: measure again and refit.
  if (interactive) setTimeout(() => { if (map.getContainer().isConnected) { map.invalidateSize(); fit(); } }, 200);
  return map;
}

/** The enlarged map: its own map in a full-screen sheet, built after the sheet has its size. */
function BigZoneMap({ onClose, ...z }: Props & { onClose: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: L.Map | null = null, gone = false;
    const t = requestAnimationFrame(async () => { if (!el.current || gone) return; map = await drawZone(el.current, z, true); if (gone) map.remove(); });
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => { gone = true; cancelAnimationFrame(t); window.removeEventListener("keydown", esc); map?.remove(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-3 sm:p-6" onClick={onClose}>
      <div className="flex h-[min(44rem,92vh)] w-[min(60rem,100%)] flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 py-3">
          <span className="h-3 w-3 rounded-full" style={{ background: z.color }} />
          <span className="flex-1 truncate font-semibold">{z.name}</span>
          <span className="text-xs text-[var(--muted)]">{z.houses.length} houses</span>
          <button type="button" onClick={onClose} className="btn-secondary py-1.5 text-sm">Close</button>
        </div>
        <div ref={el} className="min-h-0 flex-1" />
      </div>
    </div>,
    document.body,
  );
}

/**
 * Small map of one zone for its card, built once it scrolls into view. "View bigger" opens a large map
 * you can pan and zoom.
 */
export default function ZoneMiniMap(props: Props) {
  const el = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [big, setBig] = useState(false);

  useEffect(() => {
    if (!el.current) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(el.current);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!seen || !el.current) return;
    let map: L.Map | null = null, gone = false;
    drawZone(el.current, props, false).then((m) => { map = m; if (gone) m.remove(); });
    return () => { gone = true; map?.remove(); };
  }, [seen]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative">
      <div ref={el} className="z-0 h-40 w-full overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-2,rgba(0,0,0,.04))]" />
      <button type="button" onClick={() => setBig(true)} className="absolute right-2 top-2 z-[500] rounded-full bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold shadow">View bigger</button>
      {big && <BigZoneMap {...props} onClose={() => setBig(false)} />}
    </div>
  );
}
