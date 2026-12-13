"use client";
import { useEffect, useRef, useState } from "react";
import type * as L from "leaflet";
import { LEAD_STATUS, type LatLng } from "@/lib/util";
import { dotSvg } from "@/lib/dotIcons";

export type KnockPin = { id: number; lat: number; lng: number; address: string; status: string; client_id: number | null; name: string | null; notes?: string | null; knocker?: string | null; knocked_on?: string | null; can_edit?: boolean };
type Zone = { id: number; name: string; color: string; polygon: LatLng[] };

/** The 5 dots you can drop on a house, in the order they show when you tap the map. */
export const DOTS = ["not_interested", "come_back", "interested", "client", "not_home", "no_knock"] as const;

/**
 * Map for door knocking: every past knock as a colored dot and turf outlines.
 * Tap the map where a house is, then pick a colored dot for what happened.
 */
export default function KnockMap({
  knocks,
  zones,
  picked,
  onChoose,
  onSaveNote,
  onChangeStatus,
}: {
  knocks: KnockPin[];
  zones: Zone[];
  picked: LatLng | null;
  onChoose: (p: LatLng, status: string) => void;
  onSaveNote?: (id: number, notes: string) => Promise<{ ok?: boolean; error?: string }>;
  onChangeStatus?: (id: number, status: string) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const LRef = useRef<typeof L | null>(null);
  const knockLayer = useRef<L.LayerGroup | null>(null);
  const zoneLayer = useRef<L.LayerGroup | null>(null);
  const pickLayer = useRef<L.LayerGroup | null>(null);
  const onChooseRef = useRef(onChoose);
  useEffect(() => { onChooseRef.current = onChoose; }, [onChoose]);
  const onSaveNoteRef = useRef(onSaveNote);
  useEffect(() => { onSaveNoteRef.current = onSaveNote; }, [onSaveNote]);
  const onChangeStatusRef = useRef(onChangeStatus);
  useEffect(() => { onChangeStatusRef.current = onChangeStatus; }, [onChangeStatus]);
  // A pin that's been picked but not confirmed yet: it waits for the ✓.
  const [pending, setPending] = useState<{ p: LatLng; st: string } | null>(null);
  const pendingLayer = useRef<L.LayerGroup | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const Lm = (await import("leaflet")).default;
      if (cancelled || !el.current || mapRef.current) return;
      LRef.current = Lm;
      const map = Lm.map(el.current, { zoomControl: false }).setView([33.45, -112.07], 12);
      Lm.control.zoom({ position: "bottomleft" }).addTo(map);
      Lm.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 20, maxNativeZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      zoneLayer.current = Lm.layerGroup().addTo(map);
      knockLayer.current = Lm.layerGroup().addTo(map);
      pickLayer.current = Lm.layerGroup().addTo(map);
      pendingLayer.current = Lm.layerGroup().addTo(map);
      map.on("click", (e: L.LeafletMouseEvent) => {
        const p: LatLng = [e.latlng.lat, e.latlng.lng];
        setPending(null);
        Lm.popup({ closeButton: true, autoPan: true, className: "dot-picker", maxWidth: 380 }).setLatLng(e.latlng).setContent(dotPicker(p, map, (q, st) => setPending({ p: q, st }))).openOn(map);
      });
      mapRef.current = map;
      if (knocks.length) map.fitBounds(Lm.latLngBounds(knocks.map((k) => [k.lat, k.lng] as LatLng)), { padding: [30, 30], maxZoom: 17 });
      setReady(true);
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // turf outlines
  useEffect(() => {
    const Lm = LRef.current, layer = zoneLayer.current;
    if (!ready || !Lm || !layer) return;
    layer.clearLayers();
    zones.forEach((z) => {
      if (z.polygon.length >= 3) Lm.polygon(z.polygon, { color: z.color, weight: 2, fillOpacity: 0.05, interactive: false }).addTo(layer);
    });
  }, [ready, zones]);

  // past knocks
  useEffect(() => {
    const Lm = LRef.current, layer = knockLayer.current;
    if (!ready || !Lm || !layer) return;
    layer.clearLayers();
    knocks.forEach((k) => {
      const s = LEAD_STATUS[k.status];
      const link = k.status === "client" && !k.client_id ? `/clients/new?lead=${k.id}` : k.client_id ? `/clients/${k.client_id}` : `/leads/${k.id}`;
      const linkText = k.status === "client" && !k.client_id ? "Finish signup →" : k.client_id ? "Open customer →" : "Change this knock →";
      const title = k.address.startsWith("Pin at ") ? (k.name ? esc(k.name) : s?.label || "Knock") : esc(k.address);
      Lm.marker([k.lat, k.lng], { icon: Lm.divIcon({ className: "", html: dotSvg(k.status, 22), iconSize: [22, 22], iconAnchor: [11, 11], popupAnchor: [0, -10] }) })
        .bindPopup(() => pinPopup(k, title, link, linkText, (id, text) => onSaveNoteRef.current?.(id, text) ?? Promise.resolve({ error: "Can't save here." }), (id, st) => onChangeStatusRef.current?.(id, st)), { maxWidth: 280, minWidth: 236 })
        .addTo(layer);
    });
  }, [ready, knocks]);

  // picked but not confirmed: the icon with ✓ and ✕
  useEffect(() => {
    const Lm = LRef.current, layer = pendingLayer.current;
    if (!ready || !Lm || !layer) return;
    layer.clearLayers();
    if (!pending) return;
    const label = LEAD_STATUS[pending.st]?.label || "";
    const btn = "width:30px;height:30px;border-radius:9999px;border:0;display:grid;place-items:center;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.25);font-size:15px;font-weight:700";
    const m = Lm.marker(pending.p, {
      zIndexOffset: 1000,
      icon: Lm.divIcon({
        className: "",
        iconSize: [0, 0],
        html: `<div style="position:absolute;transform:translate(-14px,-14px);display:flex;align-items:center;gap:6px;white-space:nowrap">
          <span style="filter:drop-shadow(0 1px 3px rgba(0,0,0,.4))">${dotSvg(pending.st, 28)}</span>
          <button type="button" data-act="ok" title="Place ${label}" aria-label="Place ${label}" style="${btn};background:#15803d;color:#fff">✓</button>
          <button type="button" data-act="x" title="Cancel" aria-label="Cancel" style="${btn};background:#fff;color:#374151">✕</button>
        </div>`,
      }),
    }).addTo(layer);
    const node = m.getElement();
    if (node) {
      Lm.DomEvent.disableClickPropagation(node);
      node.querySelector<HTMLButtonElement>('[data-act="ok"]')?.addEventListener("click", () => {
        const cur = pending;
        setPending(null);
        onChooseRef.current(cur.p, cur.st);
      });
      node.querySelector<HTMLButtonElement>('[data-act="x"]')?.addEventListener("click", () => setPending(null));
    }
  }, [ready, pending]);

  // the spot being signed up / scheduled
  useEffect(() => {
    const Lm = LRef.current, layer = pickLayer.current;
    if (!ready || !Lm || !layer) return;
    layer.clearLayers();
    if (!picked) return;
    Lm.marker(picked, {
      interactive: false,
      icon: Lm.divIcon({
        className: "",
        html: `<div style="font-size:34px;line-height:34px;transform:translate(-50%,-100%);filter:drop-shadow(0 1px 2px rgba(0,0,0,.5))">📍</div>`,
        iconSize: [0, 0],
      }),
    }).addTo(layer);
  }, [ready, picked]);

  return (
    <div className="space-y-2">
      <div ref={el} className="h-[calc(100dvh-12rem)] md:h-[calc(100dvh-9.5rem)] min-h-[320px] w-full rounded-2xl overflow-hidden border border-gray-300 z-0" />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
        {DOTS.map((k) => (
          <span key={k} className="flex items-center gap-1"><span dangerouslySetInnerHTML={{ __html: dotSvg(k, 16) }} />{LEAD_STATUS[k].label}</span>
        ))}
        <span className="text-gray-500">• Tap a house, pick a dot, then ✓ to place it. Tap a dot to change it or add a note.</span>
      </div>
    </div>
  );
}

/** The preview for a placed pin: status, note (add or edit it right here), who and when. */
function pinPopup(k: KnockPin, title: string, link: string, linkText: string, save: (id: number, notes: string) => Promise<{ ok?: boolean; error?: string }>, change: (id: number, status: string) => void) {
  const s = LEAD_STATUS[k.status];
  const box = document.createElement("div");
  // Clicks inside the preview must not reach the map (that would open the dot picker).
  box.addEventListener("click", (e) => e.stopPropagation());
  box.addEventListener("mousedown", (e) => e.stopPropagation());
  let note = k.notes || "";
  const render = (editing: boolean, msg = "") => {
    const meta = [k.knocker ? "Placed by " + esc(k.knocker) : "", k.knocked_on ? esc(k.knocked_on) : ""].filter(Boolean).join(" · ");
    const locked = !!k.client_id || k.can_edit === false;
    // Tap another icon to change this pin's status. Customer goes through signup.
    const statusRow = locked ? "" : `<div style="display:flex;gap:4px;margin:6px 0 2px">${DOTS.map((st) =>
      `<button type="button" data-status="${st}" title="${LEAD_STATUS[st].label}" aria-label="${LEAD_STATUS[st].label}" style="padding:2px;border-radius:9999px;border:2px solid ${st === k.status ? "#0f172a" : "transparent"};background:none;cursor:pointer;line-height:0">${dotSvg(st, 24)}</button>`).join("")}</div>`;
    box.innerHTML =
      `<b>${title}</b><br>${s?.label || ""}${k.name && !k.address.startsWith("Pin at ") ? ` • ${esc(k.name)}` : ""}` +
      statusRow +
      (editing
        ? `<textarea data-note rows="3" placeholder="What happened? (optional)" style="display:block;width:100%;margin:6px 0 4px;padding:6px 8px;border:1px solid #d3d9e2;border-radius:8px;font:inherit;font-size:13px;resize:vertical">${esc(note)}</textarea>
           <div style="display:flex;gap:6px"><button type="button" data-save style="flex:1;padding:5px 8px;border:0;border-radius:8px;background:#15803d;color:#fff;font-weight:600;cursor:pointer">Save note</button><button type="button" data-cancel style="padding:5px 8px;border:1px solid #d3d9e2;border-radius:8px;background:#fff;cursor:pointer">Cancel</button></div>`
        : (note ? `<div style="margin:6px 0 2px;padding:6px 8px;border-radius:8px;background:#f3f5f8;color:#1f2937;white-space:pre-wrap;overflow-wrap:anywhere;max-height:8.5em;overflow-y:auto;line-height:1.4">${esc(note)}</div>` : "") +
          (locked ? "" : `<button type="button" data-edit style="margin-top:4px;padding:0;border:0;background:none;color:#15803d;font-weight:600;cursor:pointer">${note ? "Edit note" : "+ Add a note"}</button>`)) +
      (msg ? `<div style="color:#b91c1c;font-size:12px;margin-top:4px">${esc(msg)}</div>` : "") +
      (meta ? `<div style="color:#6b7686;font-size:11px;margin-top:4px">${meta}</div>` : "") +
      `<a href="${link}" style="font-weight:600;display:inline-block;margin-top:4px">${linkText}</a>`;
    box.querySelector("[data-edit]")?.addEventListener("click", () => render(true));
    box.querySelectorAll<HTMLButtonElement>("[data-status]").forEach((b) => b.addEventListener("click", () => {
      const st = b.dataset.status!;
      if (st === k.status) return;
      if (st === "client") { window.location.href = `/clients/new?lead=${k.id}`; return; }
      b.style.opacity = "0.5";
      change(k.id, st);
    }));
    box.querySelector("[data-cancel]")?.addEventListener("click", () => render(false));
    const ta = box.querySelector<HTMLTextAreaElement>("[data-note]");
    if (ta) setTimeout(() => ta.focus(), 0);
    box.querySelector<HTMLButtonElement>("[data-save]")?.addEventListener("click", async (ev) => {
      const b = ev.currentTarget as HTMLButtonElement;
      b.disabled = true;
      b.textContent = "Saving…";
      const r = await save(k.id, ta?.value || "");
      if (r.ok) { note = (ta?.value || "").trim(); k.notes = note; render(false); } else render(true, r.error || "Couldn't save.");
    });
  };
  render(false);
  return box;
}

/** The row of colored dots shown where you tapped. */
function dotPicker(p: LatLng, map: L.Map, choose: (p: LatLng, status: string) => void) {
  const box = document.createElement("div");
  box.innerHTML = `<div style="font-weight:600;margin-bottom:6px">What happened here?</div>`;
  const row = document.createElement("div");
  row.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;max-width:340px";
  DOTS.forEach((st) => {
    const s = LEAD_STATUS[st];
    const b = document.createElement("button");
    b.type = "button";
    b.title = s.label;
    b.style.cssText = "display:flex;flex-direction:column;align-items:center;gap:3px;width:52px;font-size:10px;line-height:1.1;color:#374151;background:none;border:0;cursor:pointer";
    b.innerHTML = `<span style="filter:drop-shadow(0 0 1px #6b7280)">${dotSvg(st, 32)}</span>${s.label}`;
    b.onclick = (ev) => {
      ev.stopPropagation();
      map.closePopup();
      choose(p, st);
    };
    row.appendChild(b);
  });
  box.appendChild(row);
  return box;
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
