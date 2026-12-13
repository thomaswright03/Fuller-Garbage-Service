"use client";
import { useEffect, useRef, useState } from "react";
import type * as L from "leaflet";
import { LEAD_STATUS, type LatLng } from "@/lib/util";

export type KnockPin = { id: number; lat: number; lng: number; address: string; status: string; client_id: number | null; name: string | null; notes?: string | null };
type Zone = { id: number; name: string; color: string; polygon: LatLng[] };

/**
 * Map for door knocking: live location, every past knock as a colored dot,
 * zone outlines, and tap-to-drop a pin for the house you're at.
 */
export default function KnockMap({
  knocks,
  zones,
  picked,
  onPick,
}: {
  knocks: KnockPin[];
  zones: Zone[];
  picked: LatLng | null;
  onPick: (p: LatLng) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const LRef = useRef<typeof L | null>(null);
  const knockLayer = useRef<L.LayerGroup | null>(null);
  const zoneLayer = useRef<L.LayerGroup | null>(null);
  const meLayer = useRef<L.LayerGroup | null>(null);
  const pickLayer = useRef<L.LayerGroup | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<{ p: LatLng; acc: number } | null>(null);
  const [follow, setFollow] = useState(true);
  const [gpsErr, setGpsErr] = useState("");
  const followRef = useRef(follow);
  followRef.current = follow;

  useEffect(() => {
    let cancelled = false;
    let watch: number | null = null;
    (async () => {
      const Lm = (await import("leaflet")).default;
      if (cancelled || !el.current || mapRef.current) return;
      LRef.current = Lm;
      const map = Lm.map(el.current, { zoomControl: false }).setView([33.45, -112.07], 12);
      Lm.control.zoom({ position: "bottomleft" }).addTo(map);
      Lm.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 20, maxNativeZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      map.createPane("me").style.zIndex = "450";
      zoneLayer.current = Lm.layerGroup().addTo(map);
      knockLayer.current = Lm.layerGroup().addTo(map);
      meLayer.current = Lm.layerGroup().addTo(map);
      pickLayer.current = Lm.layerGroup().addTo(map);
      map.on("click", (e: L.LeafletMouseEvent) => onPickRef.current([e.latlng.lat, e.latlng.lng]));
      map.on("dragstart", () => setFollow(false));
      mapRef.current = map;
      if (knocks.length) map.fitBounds(Lm.latLngBounds(knocks.map((k) => [k.lat, k.lng] as LatLng)), { padding: [30, 30], maxZoom: 17 });
      setReady(true);
      if (navigator.geolocation) {
        watch = navigator.geolocation.watchPosition(
          (pos) => {
            setGpsErr("");
            setMe({ p: [pos.coords.latitude, pos.coords.longitude], acc: pos.coords.accuracy });
          },
          () => setGpsErr("Location is off. Turn it on to see where you are, or just tap the house on the map."),
          { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
        );
      }
    })();
    return () => {
      cancelled = true;
      if (watch != null) navigator.geolocation.clearWatch(watch);
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // my location
  useEffect(() => {
    const Lm = LRef.current, map = mapRef.current, layer = meLayer.current;
    if (!ready || !Lm || !map || !layer || !me) return;
    layer.clearLayers();
    Lm.circle(me.p, { radius: me.acc, color: "#2563eb", weight: 1, fillOpacity: 0.08, interactive: false, pane: "me" }).addTo(layer);
    Lm.circleMarker(me.p, { radius: 8, color: "#fff", weight: 3, fillColor: "#2563eb", fillOpacity: 1, interactive: false, pane: "me" }).addTo(layer);
    if (followRef.current) map.setView(me.p, Math.max(map.getZoom(), 18));
  }, [ready, me]);

  // zones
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
      const linkText = k.status === "client" && !k.client_id ? "Finish signup →" : k.client_id ? "Open client →" : "Update this knock →";
      Lm.circleMarker([k.lat, k.lng], { radius: 9, color: "#fff", weight: 2, fillColor: s?.color || "#666", fillOpacity: 0.95 })
        .bindPopup(`<b>${esc(k.address)}</b><br>${s?.label || ""}${k.name ? ` • ${esc(k.name)}` : ""}<br><a href="${link}" style="font-weight:600">${linkText}</a>`)
        .addTo(layer);
    });
  }, [ready, knocks]);

  // picked spot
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

  function recenter() {
    setFollow(true);
    if (me) mapRef.current?.setView(me.p, Math.max(mapRef.current.getZoom(), 18));
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <div ref={el} className="h-[45dvh] w-full rounded-2xl overflow-hidden border border-gray-300 z-0" />
        <button type="button" onClick={recenter} className={`absolute top-2 right-2 z-[500] btn px-3 py-2 shadow ${follow && me ? "bg-blue-600 text-white" : "bg-white border border-gray-300"}`} aria-label="Center on me">
          🎯
        </button>
        {me && (
          <button type="button" onClick={() => onPick(me.p)} className="absolute bottom-3 right-2 z-[500] btn-primary py-2 px-3 shadow text-sm">
            📍 I&apos;m at this house
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-600">
        {Object.entries(LEAD_STATUS).map(([k, s]) => (
          <span key={k} className="flex items-center gap-1"><span className="h-3 w-3 rounded-full inline-block" style={{ background: s.color }} />{s.label}</span>
        ))}
        <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-full inline-block bg-blue-600" />You</span>
      </div>
      <p className="muted">{gpsErr || "Tap a house to drop a pin, or tap a dot to update a door you already knocked."}</p>
    </div>
  );
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
