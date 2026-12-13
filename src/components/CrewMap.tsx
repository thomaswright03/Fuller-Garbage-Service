"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type * as L from "leaflet";
import Icon from "./Icon";
import Toast from "./Toast";
import Portal from "./Portal";
import { markStop } from "@/app/actions";
import { directionsUrl, googleMapsLinks } from "@/lib/util";
import type { RunData } from "@/lib/crew";
import type { Stop } from "@/lib/stops";

const COLORS = { todo: "#16a34a", done: "#94a3b8", skipped: "#f59e0b" };
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The run on a map: numbered in driving order, green to do, gray done, amber skipped. Tap a pin for the stop. */
export default function CrewMap({ data }: { data: RunData }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [over, setOver] = useState<Record<number, Stop["status"]>>({});
  const [toast, setToast] = useState<{ key: number; msg: string } | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const LRef = useRef<typeof L | null>(null);
  const fitted = useRef(false);
  const [ready, setReady] = useState(false);

  const stops = useMemo(() => data.stops.map((s, i) => ({ ...s, status: over[s.id] ?? s.status, n: i + 1 })), [data.stops, over]);
  const left = stops.filter((s) => s.status === "todo");
  const noPin = stops.filter((s) => s.lat == null || s.lng == null).length;
  const links = googleMapsLinks(left);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const Lm = (await import("leaflet")).default;
      if (cancelled || !el.current || mapRef.current) return;
      LRef.current = Lm;
      const map = Lm.map(el.current, { zoomControl: false }).setView([33.35, -111.79], 12);
      Lm.control.zoom({ position: "bottomright" }).addTo(map);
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
    const route: [number, number][] = [];
    const all: [number, number][] = [];
    stops.forEach((s) => {
      if (s.lat == null || s.lng == null) return;
      all.push([s.lat, s.lng]);
      if (s.status === "todo") route.push([s.lat, s.lng]);
      const color = COLORS[s.status];
      // Done and skipped pins keep their stop number, with a small badge on top: a check, or a skip mark.
      const badge = s.status === "done"
        ? `<span class="crew-pin-badge" style="background:#16a34a"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>`
        : s.status === "skipped"
          ? `<span class="crew-pin-badge" style="background:#d97706"><svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5l9 7-9 7V5Zm13 0v14"/></svg></span>`
          : "";
      const m = Lm.marker([s.lat, s.lng], {
        zIndexOffset: s.status === "todo" ? 1000 - s.n : 0,
        icon: Lm.divIcon({
          className: "",
          html: `<div class="crew-pin crew-pin-${s.status}" style="background:${color}">${s.n}${badge}</div>`,
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        }),
      });
      const box = document.createElement("div");
      box.className = "crew-pop";
      const bins = [s.garbage && "Trash", s.recycling && "Recycling"].filter(Boolean).join(" + ");
      box.innerHTML = `
        <div class="crew-pop-k">Stop ${s.n} · ${s.status === "todo" ? "to do" : s.status}</div>
        <div class="crew-pop-a">${esc(s.address)}</div>
        <div class="crew-pop-n">${esc(s.name)} · ${bins} · ${s.cans} ${s.cans === 1 ? "can" : "cans"}</div>
        ${s.access_notes ? `<div class="crew-pop-note">${esc(s.access_notes)}</div>` : ""}
        <div class="crew-pop-row">
          <a class="crew-pop-btn" href="${esc(directionsUrl(s))}" target="_blank" rel="noreferrer">Directions</a>
          ${s.status === "todo" ? `<button type="button" class="crew-pop-btn crew-pop-done">Done</button>` : ""}
        </div>`;
      box.querySelector(".crew-pop-done")?.addEventListener("click", () => {
        map.closePopup();
        setOver((o) => ({ ...o, [s.id]: "done" }));
        navigator.vibrate?.(12);
        setToast({ key: Date.now(), msg: `Stop ${s.n} done.` });
        start(async () => {
          const r = await markStop(s.id, data.date, data.run, "done");
          if (r.error) { setOver((o) => { const c = { ...o }; delete c[s.id]; return c; }); setToast({ key: Date.now(), msg: r.error }); }
          router.refresh();
        });
      });
      m.bindPopup(box, { closeButton: false, minWidth: 220 }).addTo(layer);
    });
    if (route.length > 1) Lm.polyline(route, { color: "#16a34a", weight: 4, opacity: 0.55, dashArray: "2 8", lineCap: "round" }).addTo(layer);
    if (all.length && !fitted.current) { map.fitBounds(Lm.latLngBounds(all), { padding: [40, 40], maxZoom: 18 }); fitted.current = true; }
  }, [ready, stops, data.date, data.run, router]);

  return (
    <div className="space-y-3">
      <div className="relative">
        <div ref={el} className="h-[calc(100dvh-15rem)] md:h-[calc(100dvh-12rem)] min-h-80 w-full rounded-2xl overflow-hidden border border-[var(--border)] z-0" />
        <div className="pointer-events-none absolute left-3 top-3 z-[500] flex flex-col gap-1.5">
          <div className="pointer-events-auto rounded-xl bg-[var(--surface)]/95 backdrop-blur border border-[var(--border)] px-3 py-2 shadow-sm">
            <div className="text-sm font-bold num">{stops.length - left.length} of {stops.length} done</div>
            <div className="mt-1 flex gap-3 text-xs text-[var(--muted)]">
              <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS.todo }} />To do</span>
              <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS.done }} />Done</span>
              <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS.skipped }} />Skipped</span>
            </div>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {links.map((l, i) => (
          <a key={l} href={l} target="_blank" rel="noreferrer" className="btn-secondary flex-1 py-2.5"><Icon name="navigate" size={16} />Drive the rest{links.length > 1 ? ` (${i + 1}/${links.length})` : ""}</a>
        ))}
      </div>
      {noPin > 0 && <p className="text-xs text-[var(--muted)]">{noPin} {noPin === 1 ? "stop has" : "stops have"} no map pin yet. They&apos;re still on the Today list.</p>}
      {toast && <Portal><Toast key={toast.key} message={toast.msg} /></Portal>}
    </div>
  );
}
