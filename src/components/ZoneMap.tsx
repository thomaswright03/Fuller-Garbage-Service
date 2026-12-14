"use client";
import { useEffect, useRef, useState } from "react";
import type * as L from "leaflet";
import { deleteTurf, deleteZone, saveTurf, saveZone } from "@/app/actions";
import { MIN_CORNERS, inPoly, polyInside } from "@/lib/geo";
import { LEAD_STATUS, SERVICE_CENTER, SERVICE_ZOOM, ZONE_PALETTE, drawKnockStreets } from "@/lib/util";
import { ask as confirmBox, tell } from "@/components/Ask";

type Zone = { id: number; name: string; color: string; flat_rate: number; polygon: [number, number][]; employees: number[]; clients: number; pins?: number };
type Pin = { id: number; name: string; address: string; lat: number; lng: number; zone_color: string | null; status?: string };
type Emp = { id: number; name: string };

const COLORS = ZONE_PALETTE.slice(0, 12).map(([, c]) => c);

/** Service zones (mode "zone") or door knocking turf (mode "turf": no pay rate, assigned to knockers, knocks shown). */
export default function ZoneMap({ zones, clients, leads, employees, mode = "zone", streets, boundary = null }: { zones: Zone[]; clients: Pin[]; leads: Pin[]; employees: Emp[]; mode?: "zone" | "turf"; streets?: { name: string; lines: [number, number][][] }[]; boundary?: [number, number][] | null }) {
  const turf = mode === "turf";
  const word = turf ? "knocking area" : "zone";
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const LRef = useRef<typeof L | null>(null);
  const layers = useRef<{ zones?: L.LayerGroup; clients?: L.LayerGroup; leads?: L.LayerGroup; draft?: L.LayerGroup }>({});
  const [ready, setReady] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [points, setPoints] = useState<[number, number][]>([]);
  const [editing, setEditing] = useState<Partial<Zone> | null>(null);
  const [showLeads, setShowLeads] = useState(mode === "turf");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // Locked knocking area (has pins): the owner's password, asked in a popup before saving or deleting.
  const [ask, setAsk] = useState<null | { act: "save" | "delete"; pins: number }>(null);
  const [pw, setPw] = useState("");
  // Turf map: "boundary" draws the general boundary (thick line); "area" draws a knocking area inside it.
  const [kind, setKind] = useState<"area" | "boundary">("area");
  const minCorners = turf ? MIN_CORNERS : 3;
  const drawingRef = useRef(false);
  const clickRef = useRef<(p: [number, number]) => void>(() => {});
  // The map's click handler is attached once, so it reads the latest state through these refs.
  useEffect(() => {
    drawingRef.current = drawing;
    clickRef.current = (p) => {
      if (turf && kind === "area" && boundary && !inPoly(p, boundary)) return setErr("Outside the general boundary. Tap inside the thick line.");
      setErr("");
      setPoints((x) => [...x, p]);
    };
  });
  const outside = (z: Zone) => turf && !!boundary && z.polygon.length >= 3 && !polyInside(z.polygon, boundary);

  // init map
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const Lm = (await import("leaflet")).default;
      if (cancelled || !el.current || mapRef.current) return;
      LRef.current = Lm;
      const map = Lm.map(el.current, { zoomControl: true, tap: true } as L.MapOptions).setView(SERVICE_CENTER, SERVICE_ZOOM);
      Lm.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "© OpenStreetMap",
      }).addTo(map);
      layers.current.zones = Lm.layerGroup().addTo(map);
      layers.current.clients = Lm.layerGroup().addTo(map);
      layers.current.leads = Lm.layerGroup();
      layers.current.draft = Lm.layerGroup().addTo(map);
      map.on("click", (e: L.LeafletMouseEvent) => {
        if (drawingRef.current) clickRef.current([e.latlng.lat, e.latlng.lng]);
      });
      mapRef.current = map;
      // initial view
      const all: [number, number][] = [...clients.map((c) => [c.lat, c.lng] as [number, number]), ...zones.flatMap((z) => z.polygon)];
      if (all.length) map.fitBounds(Lm.latLngBounds(all), { padding: [30, 30], maxZoom: 16 });
      else if (navigator.geolocation)
        navigator.geolocation.getCurrentPosition((p) => map.setView([p.coords.latitude, p.coords.longitude], 15), () => {}, { timeout: 8000 });
      // Zone names only when zoomed in far enough to read them without piling up.
      const labels = () => el.current?.classList.toggle("labels-off", map.getZoom() < 15);
      map.on("zoomend", labels);
      labels();
      setReady(true);
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // zones + clients
  useEffect(() => {
    const Lm = LRef.current;
    if (!ready || !Lm) return;
    const zl = layers.current.zones!;
    zl.clearLayers();
    drawKnockStreets(Lm, zl, streets);
    if (boundary && !(drawing && kind === "boundary")) {
      // General boundary: a really thick, bold line (white halo so it reads on any tiles).
      Lm.polygon(boundary, { color: "#ffffff", weight: 12, opacity: 0.9, fill: false, interactive: false }).addTo(zl);
      Lm.polygon(boundary, { color: "#0f172a", weight: 7, opacity: 1, fillColor: "#0f172a", fillOpacity: 0.04, interactive: false }).addTo(zl);
    }
    zones.forEach((z) => {
      if (z.polygon.length < 3 || editing?.id === z.id) return;
      const poly = Lm.polygon(z.polygon, { color: z.color, weight: 2, fillOpacity: 0.15 });
      const short = z.name.replace(/\s*\(demo\)\s*/i, "").replace(/^Arcadia /, "");
      poly.bindTooltip(escapeHtml(short.length > 14 ? `${short.slice(0, 13)}…` : short), { permanent: true, direction: "center", className: "zone-label" });
      poly.on("click", (e) => {
        if (drawingRef.current) return;
        Lm.DomEvent.stopPropagation(e);
        setEditing({ ...z });
        setErr("");
      });
      poly.addTo(zl);
    });
    const cl = layers.current.clients!;
    cl.clearLayers();
    clients.forEach((c) => {
      Lm.circleMarker([c.lat, c.lng], { radius: 7, color: "#fff", weight: 2, fillColor: c.zone_color || "#111827", fillOpacity: 1 })
        .bindPopup(`<b>${escapeHtml(c.name)}</b><br>${escapeHtml(c.address)}<br><a href="/clients/${c.id}">Open customer →</a>`)
        .addTo(cl);
    });
  }, [ready, zones, clients, editing?.id, streets, boundary, drawing, kind]);

  // leads layer
  useEffect(() => {
    const Lm = LRef.current;
    const map = mapRef.current;
    if (!ready || !Lm || !map) return;
    const ll = layers.current.leads!;
    ll.clearLayers();
    leads.forEach((l) => {
      Lm.circleMarker([l.lat, l.lng], { radius: 5, color: LEAD_STATUS[l.status || ""]?.color || "#666", weight: 2, fillOpacity: 0.5 })
        .bindPopup(`<b>${escapeHtml(l.address)}</b><br>${LEAD_STATUS[l.status || ""]?.label || ""}<br><a href="/leads/${l.id}">Open lead →</a>`)
        .addTo(ll);
    });
    if (showLeads) ll.addTo(map);
    else ll.remove();
  }, [ready, leads, showLeads]);

  // While drawing, taps go to the map (a corner), not to dots or shapes under the finger.
  useEffect(() => { el.current?.classList.toggle("map-drawing", drawing); }, [drawing]);

  // draft polygon
  useEffect(() => {
    const Lm = LRef.current;
    if (!ready || !Lm) return;
    const dl = layers.current.draft!;
    dl.clearLayers();
    const pts = drawing ? points : editing?.polygon || [];
    if (!drawing && !editing) return;
    const thick = drawing && kind === "boundary";
    const color = thick ? "#0f172a" : editing?.color || "#16a34a";
    if (pts.length >= 2) Lm.polygon(pts, { color, weight: thick ? 7 : 3, dashArray: drawing ? "6 6" : undefined, fillOpacity: thick ? 0.04 : 0.2 }).addTo(dl);
    pts.forEach((p) => Lm.circleMarker(p, { radius: 6, color, fillColor: "#fff", fillOpacity: 1, weight: 3 }).addTo(dl));
  }, [ready, points, drawing, editing, kind]);

  function startNew() {
    setKind("area");
    setEditing({ name: "", color: COLORS[zones.length % COLORS.length], flat_rate: 0, employees: [], polygon: [] });
    setPoints([]);
    setDrawing(true);
    setErr("");
  }
  function redraw() {
    setKind("area");
    setPoints([]);
    setDrawing(true);
  }
  async function finishDrawing() {
    if (points.length < minCorners) return setErr(`Tap at least ${minCorners} corners on the map (${points.length} so far).`);
    if (turf && boundary && !polyInside(points, boundary)) return setErr("Outside the general boundary: a side of this area crosses the thick line. Undo and move the corners inside.");
    setEditing((e) => ({ ...e, polygon: points }));
    setDrawing(false);
    setErr("");
  }
  function cancel() {
    setKind("area");
    setDrawing(false);
    setPoints([]);
    setEditing(null);
    setErr("");
  }
  async function save(password?: string) {
    if (!editing) return;
    if (turf && editing.pins && !password) return setAsk({ act: "save", pins: editing.pins });
    setBusy(true);
    const r = await (turf ? saveTurf : saveZone)({
      password,
      id: editing.id,
      name: editing.name || "",
      color: editing.color || "#16a34a",
      flat_rate: Number(editing.flat_rate) || 0,
      polygon: (editing.polygon || []) as [number, number][],
      employees: editing.employees || [],
    });
    setBusy(false);
    if (r && "error" in r && r.error) {
      if (r.error.startsWith("locked:")) return setAsk({ act: "save", pins: Number(r.error.slice(7)) });
      return setErr(r.error);
    }
    if (r && "warning" in r && r.warning) await tell(String(r.warning));
    setAsk(null); setPw("");
    cancel();
  }
  async function remove(password?: string) {
    if (!editing?.id) return;
    if (turf && editing.pins && !password) return setAsk({ act: "delete", pins: editing.pins });
    if (!password && !(await confirmBox(turf ? `Delete knocking area "${editing.name}"?` : `Delete zone "${editing.name}"? Customers stay, they just won't have a zone.`, { yes: "Delete", danger: true }))) return;
    setBusy(true);
    const r = turf ? await deleteTurf(editing.id, password) : await deleteZone(editing.id);
    setBusy(false);
    if (r && "error" in r && r.error) {
      if (r.error.startsWith("locked:")) return setAsk({ act: "delete", pins: Number(r.error.slice(7)) });
      return setErr(r.error);
    }
    setAsk(null); setPw("");
    cancel();
  }
  function locate() {
    navigator.geolocation?.getCurrentPosition((p) => mapRef.current?.setView([p.coords.latitude, p.coords.longitude], 16));
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        <div ref={el} className="h-[60dvh] w-full rounded-2xl overflow-hidden border border-gray-300 z-0" />
        <div className="absolute top-2 right-2 z-[500] flex flex-col gap-2">
          <button onClick={locate} className="btn-secondary px-3 py-2 shadow">📍</button>
        </div>
      </div>

      {drawing && (
          <div className="card space-y-2 border-green-600">
            <p className="text-sm font-medium">{turf && kind === "boundary" ? "General boundary: tap" : "Tap"} the map to drop each corner of the {turf && kind === "boundary" ? "boundary" : word} (<b className={points.length >= minCorners ? "text-[var(--accent-text)]" : "text-amber-600"}>{points.length}</b> of at least {minCorners}).{turf && kind === "area" && boundary ? " Stay inside the thick line." : ""}</p>
            <div className="flex gap-2">
              <button className="btn-secondary flex-1 py-2" onClick={() => setPoints((p) => p.slice(0, -1))} disabled={!points.length}>Undo</button>
              <button className="btn-secondary flex-1 py-2" onClick={cancel}>Cancel</button>
              <button className="btn-primary flex-1 py-2" onClick={finishDrawing} disabled={busy}>{busy ? "Saving…" : turf && kind === "boundary" ? "Save boundary" : "Done"}</button>
            </div>
            {err && <p className="text-red-700 text-sm">{err}</p>}
          </div>
        )}

      {!drawing && !editing && (
        <div className="space-y-2">
          {/* The general boundary is locked: it can't be redrawn or deleted here. */}
          {turf && <p className="flex items-center gap-2 text-xs text-[var(--muted)]"><span className="inline-block h-1.5 w-5 rounded-full bg-[#0f172a] ring-2 ring-white" />The thick line is the general boundary. It&apos;s locked; draw knocking areas inside it.</p>}
          <div className="flex gap-2">
            <button onClick={startNew} disabled={turf && !boundary} className="btn-primary flex-1 disabled:opacity-50">+ Draw a {turf ? "knocking area" : word}</button>
            <button onClick={() => setShowLeads((s) => !s)} className="btn-secondary flex-1">{showLeads ? "Hide" : "Show"} door knocks</button>
          </div>
        </div>
      )}

      {!drawing && editing && (
        <div className="card space-y-3">
          <h2 className="h2">{editing.id ? `Edit ${word}` : `New ${word}`}</h2>
          <div>
            <label className="label">{turf ? "Knocking area name" : "Zone name"}</label>
            <input className="input" value={editing.name || ""} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. Maple Ridge" />
          </div>
          <div>
            <label className="label">Color</label>
            <div className="flex gap-2 flex-wrap">
              {COLORS.map((c) => (
                <button key={c} type="button" onClick={() => setEditing({ ...editing, color: c })} className={`h-9 w-9 rounded-full border-4 ${editing.color === c ? "border-gray-900" : "border-white"}`} style={{ background: c }} aria-label={c} />
              ))}
            </div>
          </div>
          <div className={turf ? "hidden" : ""}>
            <label className="label">Flat zone rate ($ per week to the worker)</label>
            <input className="input" inputMode="decimal" value={editing.flat_rate ?? ""} onChange={(e) => setEditing({ ...editing, flat_rate: e.target.value as unknown as number })} />
            <p className="muted mt-1">Used for workers on the flat zone rate. You can change it per person on their commission tab.</p>
          </div>
          <div>
            <span className="label">{turf ? "Which door knocker?" : "Who works this zone?"}</span>
            {employees.length === 0 && <p className="muted">Add employees on the Team page first.</p>}
            <div className="flex flex-wrap gap-2">
              {employees.map((emp) => {
                const on = editing.employees?.includes(emp.id);
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => setEditing({ ...editing, employees: on ? editing.employees!.filter((x) => x !== emp.id) : [...(editing.employees || []), emp.id] })}
                    className={`pill py-2 px-3 text-sm border ${on ? "bg-green-700 text-white border-green-700" : "bg-white text-gray-700"}`}
                  >
                    {on ? "✓ " : ""}{emp.name}
                  </button>
                );
              })}
            </div>
          </div>
          {editing.id && !turf && <p className="muted">{editing.clients} customers in this zone.</p>}
          {err && <p className="text-red-700 text-sm">{err}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-secondary" onClick={redraw}>Redraw shape</button>
            <button className="btn-secondary" onClick={cancel}>Cancel</button>
            {editing.id && <button className="btn-danger" onClick={() => remove()} disabled={busy}>Delete</button>}
            <button className={`btn-primary ${editing.id ? "" : "col-span-2"}`} onClick={() => save()} disabled={busy}>{busy ? "Saving…" : `Save ${word}`}</button>
          </div>
        </div>
      )}

      {!drawing && !editing && (
        <div className="card">
          <h2 className="h2">{turf ? "Knocking areas" : "Zones"}</h2>
          {zones.length === 0 && <p className="muted mt-1">No {word}s yet. Tap &quot;Draw a {word}&quot;, then tap the corners of a neighborhood.</p>}
          <ul className="divide-y mt-1">
            {zones.map((z) => (
              <li key={z.id}>
                <button className="w-full flex justify-between items-center py-3 text-left" onClick={() => { setEditing({ ...z }); mapRef.current?.fitBounds(LRef.current!.latLngBounds(z.polygon), { padding: [30, 30] }); }}>
                  <span className="flex items-center gap-2"><span className="h-4 w-4 rounded-full" style={{ background: z.color }} />{z.name}{turf && !!z.pins && <span title="Has pins: changing it needs your password" className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-xs font-semibold text-[var(--muted)]"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>Locked: has {z.pins} pins</span>}{outside(z) && <span title="Outside the general boundary" className="grid h-5 w-5 place-items-center rounded-full bg-amber-400 text-xs font-black text-amber-950">!</span>}{outside(z) && <span className="text-xs font-medium text-amber-600">outside boundary</span>}</span>
                  <span className="muted">{turf ? "" : `${z.clients} customers • `}{employees.filter((e) => z.employees.includes(e.id)).map((e) => e.name.split(" ")[0]).join(", ") || "nobody assigned"}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {ask && (
        <div className="fixed inset-0 z-[2000] grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" onClick={() => { setAsk(null); setPw(""); }}>
          <form className="card w-full max-w-sm space-y-3 shadow-[var(--shadow-lg)]" onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => { e.preventDefault(); if (ask.act === "save") save(pw); else remove(pw); }}>
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-amber-400/25 text-amber-700"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg></span>
              <div><div className="font-bold">This area is locked</div><div className="text-sm text-[var(--muted)]">It has {ask.pins} {ask.pins === 1 ? "pin" : "pins"} in it. Enter your password to {ask.act === "save" ? "save the change" : "delete it"}.</div></div>
            </div>
            <input type="password" autoFocus className="input" placeholder="Your password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" aria-label="Your password" />
            {err && <p className="text-sm font-medium text-red-600">{err}</p>}
            <div className="flex gap-2">
              <button type="button" className="btn-secondary flex-1" onClick={() => { setAsk(null); setPw(""); setErr(""); }}>Cancel</button>
              <button className={`${ask.act === "delete" ? "bg-red-600 text-white rounded-xl font-semibold" : "btn-primary"} flex-1 py-2`} disabled={busy || !pw}>{busy ? "Checking…" : ask.act === "save" ? "Unlock and save" : "Unlock and delete"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
