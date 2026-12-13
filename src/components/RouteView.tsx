"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Icon from "./Icon";
import { useRouter } from "next/navigation";
import type * as L from "leaflet";
import { toggleService } from "@/app/actions";
import { googleMapsLinks, orderStops, type LatLng } from "@/lib/util";

type Stop = {
  id: number; name: string; address: string; lat: number | null; lng: number | null; cans: number;
  access_notes: string | null; phone: string | null; zone_name: string | null; zone_color: string | null; why: string; done_by: string | null;
};

export default function RouteView({ stops, date, kind, owner, workers, meId }: { stops: Stop[]; date: string; kind: "out" | "in"; owner: boolean; workers: { id: number; name: string }[]; meId: number }) {
  const router = useRouter();
  const [start, setStart] = useState<LatLng | null>(null);
  const [doneLocal, setDoneLocal] = useState<Record<number, boolean>>({});
  const [worker, setWorker] = useState<number>(meId);
  const [, startTransition] = useTransition();
  const ordered = useMemo(() => orderStops(stops, start), [stops, start]);
  const isDone = (s: Stop) => (s.id in doneLocal ? doneLocal[s.id] : !!s.done_by);
  const left = ordered.filter((s) => !isDone(s));
  const links = googleMapsLinks(left);

  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const LRef = useRef<typeof L | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const Lm = (await import("leaflet")).default;
      if (cancelled || !el.current || mapRef.current) return;
      LRef.current = Lm;
      const map = Lm.map(el.current).setView([33.45, -112.07], 12);
      Lm.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      layerRef.current = Lm.layerGroup().addTo(map);
      mapRef.current = map;
      setReady(true);
    })();
    return () => { cancelled = true; mapRef.current?.remove(); mapRef.current = null; };
  }, []);

  useEffect(() => {
    const Lm = LRef.current, map = mapRef.current, layer = layerRef.current;
    if (!ready || !Lm || !map || !layer) return;
    layer.clearLayers();
    const pts: LatLng[] = [];
    if (start) { pts.push(start); Lm.circleMarker(start, { radius: 8, color: "#2563eb", fillOpacity: 1 }).addTo(layer); }
    ordered.forEach((s, i) => {
      if (s.lat == null || s.lng == null) return;
      pts.push([s.lat, s.lng]);
      const done = s.id in doneLocal ? doneLocal[s.id] : !!s.done_by;
      Lm.marker([s.lat, s.lng], {
        icon: Lm.divIcon({
          className: "",
          html: `<div style="background:${done ? "#9ca3af" : s.zone_color || "#15803d"};color:#fff;border:2px solid #fff;border-radius:9999px;width:28px;height:28px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;box-shadow:0 1px 3px rgba(0,0,0,.4)">${done ? "✓" : i + 1}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
      }).bindPopup(`<b>${i + 1}. ${s.name}</b><br>${s.address}`).addTo(layer);
    });
    if (pts.length > 1) Lm.polyline(pts, { color: "#15803d", weight: 3, opacity: 0.6 }).addTo(layer);
    if (pts.length) map.fitBounds(Lm.latLngBounds(pts), { padding: [30, 30], maxZoom: 17 });
  }, [ready, ordered, start, doneLocal]);

  function useMyLocation() {
    navigator.geolocation?.getCurrentPosition((p) => setStart([p.coords.latitude, p.coords.longitude]), () => alertless(), { enableHighAccuracy: true, timeout: 10000 });
  }
  function alertless() { /* location blocked: keep default order */ }

  function toggle(s: Stop) {
    const next = !isDone(s);
    setDoneLocal((d) => ({ ...d, [s.id]: next }));
    startTransition(async () => {
      await toggleService(s.id, date, kind, next, owner ? worker : null);
      router.refresh();
    });
  }

  function go(params: Record<string, string>) {
    const u = new URL(window.location.href);
    Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
    router.push(u.pathname + u.search);
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => go({ kind: "out" })} className={kind === "out" ? "btn-primary" : "btn-secondary"}><Icon name="arrowDown" size={16} />To curb</button>
        <button onClick={() => go({ kind: "in" })} className={kind === "in" ? "btn-primary" : "btn-secondary"}><Icon name="arrowUp" size={16} />Back up</button>
      </div>
      <input type="date" className="input" value={date} onChange={(e) => e.target.value && go({ date: e.target.value })} />
      <div ref={el} className="h-[40dvh] w-full rounded-2xl overflow-hidden border border-gray-300 z-0" />
      <div className="flex flex-wrap gap-2">
        <button onClick={useMyLocation} className="btn-secondary py-2 flex-1"><Icon name="pin" size={16} />Start from me</button>
        {links.map((l, i) => (
          <a key={l} href={l} target="_blank" className="btn-secondary py-2 flex-1"><Icon name="map" size={16} />Google Maps{links.length > 1 ? ` (${i + 1}/${links.length})` : ""}</a>
        ))}
      </div>
      {owner && workers.length > 1 && (
        <div>
          <label className="label">Checking off as</label>
          <select className="input" value={worker} onChange={(e) => setWorker(Number(e.target.value))}>
            {workers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </div>
      )}
      <p className="muted">{ordered.length - left.length} of {ordered.length} done • {left.reduce((a, s) => a + s.cans, 0)} cans left</p>
      {ordered.length === 0 && <div className="card muted">No houses on this route. Clients show up here based on their garbage and recycling days{owner ? "" : " in your zones"}.</div>}
      <ul className="space-y-2">
        {ordered.map((s, i) => {
          const done = isDone(s);
          return (
            <li key={s.id} className={`card flex gap-3 items-start ${done ? "opacity-60" : ""}`}>
              <div className="h-8 w-8 shrink-0 rounded-full text-white font-bold flex items-center justify-center" style={{ background: done ? "#9ca3af" : s.zone_color || "#15803d" }}>{i + 1}</div>
              <div className="flex-1 min-w-0">
                <a href={`/clients/${s.id}`} className="font-semibold block truncate">{s.name}</a>
                <div className="text-sm text-gray-700 truncate">{s.address}</div>
                <div className="muted">{s.cans} cans • {s.why}{s.zone_name ? ` • ${s.zone_name}` : ""}{s.lat == null ? " • no map pin" : ""}</div>
                {s.access_notes && <div className="text-sm bg-amber-50 rounded-lg px-2 py-1 mt-1">{s.access_notes}</div>}
                {done && s.done_by && <div className="muted">Done by {s.done_by}</div>}
              </div>
              <button onClick={() => toggle(s)} className={`shrink-0 h-12 w-12 rounded-xl border-2 text-2xl ${done ? "bg-green-600 border-green-600 text-white" : "border-gray-300 bg-white"}`} aria-label={done ? "Mark not done" : "Mark done"}>
                {done ? "✓" : ""}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
