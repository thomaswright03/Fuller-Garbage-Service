"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type * as L from "leaflet";
import Icon from "./Icon";
import Toast from "./Toast";
import Portal from "./Portal";
import { markStop } from "@/app/actions";
import { directionsUrl, googleMapsLinks, SERVICE_CENTER, SERVICE_ZOOM } from "@/lib/util";
import type { RunData } from "@/lib/crew";
import type { Stop } from "@/lib/stops";

const COLORS = { todo: "#475569", done: "#16a34a", skipped: "#f59e0b" };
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
      const map = Lm.map(el.current, { zoomControl: false }).setView(SERVICE_CENTER, SERVICE_ZOOM);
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
      // To do: slate with the stop number. Done: green with a bold white check, number on a small corner tag.
      // Skipped: amber with the number and a small skip badge.
      const inner = s.status === "done"
        ? `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5l5 5L19.5 7"/></svg><span class="crew-pin-tag">${s.n}</span>`
        : s.status === "skipped"
          ? `${s.n}<span class="crew-pin-badge" style="background:#b45309"><svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5l9 7-9 7V5Zm13 0v14"/></svg></span>`
          : String(s.n);
      const m = Lm.marker([s.lat, s.lng], {
        zIndexOffset: s.status === "todo" ? 1000 - s.n : 0,
        icon: Lm.divIcon({
          className: "",
          html: `<div class="crew-pin crew-pin-${s.status}">${inner}</div>`,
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
        ${s.photo_v ? `<a href="/crew/photo/${s.id}?v=${s.photo_v}" target="_blank" rel="noreferrer" class="crew-pop-photo"><img src="/crew/photo/${s.id}?v=${s.photo_v}" alt="Where the cans are" loading="lazy"/><span>Where the cans are</span></a>` : ""}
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
    if (route.length > 1) Lm.polyline(route, { color: "#475569", weight: 4, opacity: 0.55, dashArray: "2 8", lineCap: "round" }).addTo(layer);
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
              <span className="flex items-center gap-1"><i className="grid place-items-center h-3 w-3 rounded-full" style={{ background: COLORS.done }}><Icon name="check" size={8} strokeWidth={4} className="text-white" /></i>Done</span>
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
