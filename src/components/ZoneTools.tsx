"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Icon from "./Icon";
import { mergeZones, moveClientZone, setZoneCrew, setTurfKnockers, setZoneDay, splitZone } from "@/app/actions";
import { DAYS } from "@/lib/util";

type ZoneLite = { id: number; name: string; n: number; pickup_day: string | null; color?: string };
type House = { id: number; address: string; name: string; garbage_day: string | null };

function useAct() {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string; ok?: boolean }>, after?: () => void) => start(async () => { setErr(null); const r = await fn(); if (r.error) setErr(r.error); else { after?.(); router.refresh(); } });
  return { err, pending, run };
}

type Option = { id: number; label: string; sameDay: boolean; name: string; color: string; day: string | null; n: number; cap: number; miles: number | null };

/** Tell the zones map which zone to highlight (and where the house is). Null clears it. */
function hoverZone(id: number | null, house?: [number, number] | null) {
  window.dispatchEvent(new CustomEvent("zone-hover", { detail: id == null ? null : { id, house: house || null } }));
}

/**
 * Zone picker that matches the app: a card popover (in a portal, flips up near the bottom of the screen),
 * grouped by same pickup day, with color, day, how full and how far. Hovering or arrowing onto an option
 * highlights that zone on the map.
 */
export function ZonePicker({ options, onPick, house, placeholder = "Assign to zone…", disabled, grouped = true }: { grouped?: boolean; options: Option[]; onPick: (id: number) => void; house?: [number, number] | null; placeholder?: string; disabled?: boolean }) {
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; maxH: number } | null>(null);
  const [active, setActive] = useState(-1);
  const ordered = [...options.filter((o) => o.sameDay), ...options.filter((o) => !o.sameDay)];
  const place = () => {
    const r = btn.current!.getBoundingClientRect();
    const width = Math.min(Math.max(r.width, 340), window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
    setPos(below >= 280 || below >= above ? { left, top: r.bottom + 6, width, maxH: Math.min(420, below) } : { left, bottom: window.innerHeight - r.top + 6, width, maxH: Math.min(420, above) });
  };
  const close = () => { setOpen(false); setActive(-1); hoverZone(null); btn.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    place();
    const out = (e: MouseEvent) => { if (!list.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) { setOpen(false); setActive(-1); hoverZone(null); } };
    const move = () => place();
    document.addEventListener("mousedown", out);
    window.addEventListener("resize", move);
    window.addEventListener("scroll", move, true);
    return () => { document.removeEventListener("mousedown", out); window.removeEventListener("resize", move); window.removeEventListener("scroll", move, true); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const o = ordered[active];
    hoverZone(o ? o.id : null, house);
    if (o) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = (e: React.KeyboardEvent) => {
    if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) { e.preventDefault(); setOpen(true); setActive(0); return; }
    if (!open) return;
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(ordered.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Enter" && ordered[active]) { e.preventDefault(); const id = ordered[active].id; close(); onPick(id); }
  };
  const row = (o: Option, i: number) => {
    const full = o.n >= o.cap, near = !full && o.n >= o.cap - 2;
    return (
      <button key={o.id} type="button" role="option" aria-selected={i === active} data-i={i}
        onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)}
        onClick={() => { close(); onPick(o.id); }}
        className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${i === active ? "bg-[var(--surface-2,rgba(0,0,0,.05))]" : ""} ${o.sameDay ? "" : "opacity-75"}`}>
        <span className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white/60" style={{ background: o.color }} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{o.name}</span>
          <span className="mt-1 flex items-center gap-2">
            <span className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--border)]"><span className={`block h-full rounded-full ${full ? "bg-red-500" : near ? "bg-amber-500" : "bg-[var(--accent)]"}`} style={{ width: `${Math.min(100, (o.n / o.cap) * 100)}%` }} /></span>
            <span className={`text-[11px] num ${full ? "font-semibold text-red-600" : near ? "text-amber-600" : "text-[var(--muted)]"}`}>{o.n}/{o.cap}{full ? " full" : ""}</span>
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className="pill text-[11px] font-semibold bg-[var(--surface-2,rgba(0,0,0,.05))]">{o.day ? o.day.slice(0, 3) : "Any"}</span>
          {o.miles != null && <span className="text-[11px] text-[var(--muted)] num">{o.miles.toFixed(2)} mi</span>}
        </span>
      </button>
    );
  };
  const same = ordered.filter((o) => o.sameDay).length;
  return (
    <>
      <button ref={btn} type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} onClick={() => (open ? close() : (setOpen(true), setActive(-1)))} onKeyDown={key}
        className="input flex w-auto min-w-48 items-center justify-between gap-2 py-1.5 text-sm font-medium">
        <span>{placeholder}</span><Icon name="chevronDown" size={15} />
      </button>
      {open && pos && createPortal(
        <div ref={list} role="listbox" tabIndex={-1} onKeyDown={key} onMouseLeave={() => { setActive(-1); hoverZone(null); }}
          className="fixed z-[1000] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1.5 text-[var(--text)] shadow-xl"
          style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width, maxHeight: pos.maxH }}>
          {grouped && same > 0 && <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Same pickup day</div>}
          {ordered.slice(0, same).map((o, i) => row(o, i))}
          {grouped && ordered.length > same && <div className="px-2.5 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Other pickup days (asks first)</div>}
          {ordered.slice(same).map((o, i) => row(o, same + i))}
          {!ordered.length && <p className="px-3 py-2 text-sm text-[var(--muted)]">No zones yet.</p>}
        </div>, document.body)}
    </>
  );
}

/** "Needs a zone" row: nearby zones (same pickup day first). Going over the cap or distance is allowed by hand. */
export function PlaceCustomer({ clientId, options, house }: { clientId: number; options: Option[]; house?: [number, number] | null }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const put = (zoneId: number) => start(async () => {
    setErr(null);
    // Owner placing by hand: full or spread-out zones are fine (it just goes over 20). Only a different pickup day is blocked.
    let r = await moveClientZone(clientId, zoneId, true);
    if (r.error && r.dayConflict && window.confirm(`${r.error}\n\nPut them in anyway? They'll be picked up on the zone's day with the rest of the run.`)) r = await moveClientZone(clientId, zoneId, "day");
    if (r.error) setErr(r.error); else router.refresh();
  });
  return (
    <div className="flex flex-col items-end gap-1">
      <ZonePicker options={options} house={house} onPick={put} disabled={pending} placeholder={pending ? "Saving…" : "Assign to zone…"} />
      {err && <span className="text-xs text-red-600 max-w-64 text-right">{err}</span>}
    </div>
  );
}

export function ZoneDay({ zoneId, value }: { zoneId: number; value: string | null }) {
  const { err, pending, run } = useAct();
  return (
    <div>
      <select aria-label="Pickup day" disabled={pending} value={value || ""} className="input w-auto py-1 text-xs" onChange={(e) => run(() => setZoneDay(zoneId, e.target.value || null))}>
        <option value="">No day set</option>
        {DAYS.map((d) => <option key={d}>{d}</option>)}
      </select>
      {err && <p className="text-xs text-red-600 mt-1">{err}</p>}
    </div>
  );
}

export function ZoneCrew({ zoneId, crew, assigned }: { zoneId: number; crew: { id: number; name: string }[]; assigned: number[] }) {
  const { pending, run } = useAct();
  const [sel, setSel] = useState(assigned);
  return (
    <div className="flex flex-wrap gap-1.5">
      {crew.map((c) => {
        const on = sel.includes(c.id);
        return (
          <button key={c.id} type="button" disabled={pending} aria-pressed={on}
            onClick={() => { const next = on ? sel.filter((x) => x !== c.id) : [...sel, c.id]; setSel(next); run(() => setZoneCrew(zoneId, next)); }}
            className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${on ? "border-transparent bg-[var(--accent)] text-white" : "border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--surface-2)]"}`}>
            {on && <Icon name="check" size={11} className="inline mr-0.5" />}{c.name.split(" ")[0]}
          </button>
        );
      })}
      {crew.length === 0 && <span className="text-xs text-[var(--muted)]">No crew yet</span>}
    </div>
  );
}

/** Door knockers for one knocking area: tap names to add or remove (same chips as zone crew). */
export function TurfKnockers({ turfId, knockers, assigned }: { turfId: number; knockers: { id: number; name: string }[]; assigned: number[] }) {
  const { pending, run } = useAct();
  const [sel, setSel] = useState(assigned);
  return (
    <div className="flex flex-wrap gap-1.5">
      {knockers.map((c) => {
        const on = sel.includes(c.id);
        return (
          <button key={c.id} type="button" disabled={pending} aria-pressed={on}
            onClick={() => { const next = on ? sel.filter((x) => x !== c.id) : [...sel, c.id]; setSel(next); run(() => setTurfKnockers(turfId, next)); }}
            className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${on ? "border-transparent bg-[var(--accent)] text-white" : "border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--surface-2)]"}`}>
            {on && <Icon name="check" size={11} className="inline mr-0.5" />}{c.name.split(" ")[0]}
          </button>
        );
      })}
      {knockers.length === 0 && <span className="text-xs text-[var(--muted)]">No door knockers yet</span>}
    </div>
  );
}

/** Pick houses that become a new zone. Shows the before/after counts before saving. */
export function SplitZone({ zone, houses }: { zone: ZoneLite; houses: House[] }) {
  const { err, pending, run } = useAct();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [name, setName] = useState(`${zone.name} B`);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="text-sm font-semibold text-[var(--accent-text)]">Split…</button>;
  return (
    <div className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 space-y-2 w-full">
      <div className="text-sm font-semibold">Split {zone.name}: pick the houses for the new zone</div>
      <div className="flex gap-2 text-xs">
        <button type="button" className="underline" onClick={() => setPicked(houses.slice(0, Math.floor(houses.length / 2)).map((h) => h.id))}>First half</button>
        <button type="button" className="underline" onClick={() => setPicked(houses.slice(Math.floor(houses.length / 2)).map((h) => h.id))}>Second half</button>
        <button type="button" className="underline" onClick={() => setPicked([])}>None</button>
      </div>
      <ul className="max-h-56 overflow-y-auto divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)]">
        {houses.map((h) => (
          <li key={h.id}><label className="flex items-center gap-2 px-2.5 py-1.5 text-sm cursor-pointer"><input type="checkbox" checked={picked.includes(h.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, h.id] : picked.filter((x) => x !== h.id))} /><span className="truncate">{h.address}</span></label></li>
        ))}
      </ul>
      <input className="input py-1.5 text-sm" value={name} onChange={(e) => setName(e.target.value)} aria-label="New zone name" />
      <p className="text-xs text-[var(--muted)]">Preview: {zone.name} keeps {houses.length - picked.length} · {name || "new zone"} gets {picked.length}. Same pickup day and crew.</p>
      {err && <p className="text-xs text-red-600">{err}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={pending || !picked.length} onClick={() => run(() => splitZone(zone.id, picked, name), () => { setOpen(false); setPicked([]); })} className="btn-primary py-1.5 text-sm disabled:opacity-50">Save split</button>
        <button type="button" onClick={() => setOpen(false)} className="btn-secondary py-1.5 text-sm">Cancel</button>
      </div>
    </div>
  );
}

export function MergeZones({ zones, cap }: { zones: ZoneLite[]; cap: number }) {
  const { err, pending, run } = useAct();
  const [a, setA] = useState<number>(0), [b, setB] = useState<number>(0);
  const total = (zones.find((z) => z.id === a)?.n || 0) + (zones.find((z) => z.id === b)?.n || 0);
  const dayA = zones.find((z) => z.id === a)?.pickup_day || null;
  const opts = (zs: ZoneLite[]) => zs.map((z) => ({ id: z.id, label: z.name, sameDay: true, name: z.name, color: z.color || "#6b7280", day: z.pickup_day, n: z.n, cap, miles: null }));
  return (
    <div className="card space-y-2">
      <h2 className="h2">Merge two zones</h2>
      <div className="flex flex-wrap items-center gap-2">
        <ZonePicker grouped={false} options={opts(zones)} onPick={setA} placeholder={zones.find((z) => z.id === a)?.name || "Keep…"} />
        <span className="text-sm text-[var(--muted)]">absorbs</span>
        <ZonePicker grouped={false} options={opts(zones.filter((z) => z.id !== a && (!dayA || !z.pickup_day || z.pickup_day === dayA)))} onPick={setB} placeholder={zones.find((z) => z.id === b)?.name || "Zone…"} />
        <button type="button" disabled={pending || !a || !b} onClick={() => run(() => mergeZones(a, b), () => { setA(0); setB(0); })} className="btn-secondary py-2 text-sm disabled:opacity-50">Merge</button>
      </div>
      {a > 0 && b > 0 && <p className={`text-xs ${total > cap ? "text-red-600" : "text-[var(--muted)]"}`}>Together: {total} / {cap} customers{total > cap ? " · too many" : ""}</p>}
      {err && <p className="text-xs text-red-600">{err}</p>}
    </div>
  );
}

/** Zone card wrapper: hovering it highlights the zone on the zones map. */
export function HoverZone({ id, children, className }: { id: number; children: React.ReactNode; className?: string }) {
  return (
    <section id={`zone-${id}`} className={className}
      onMouseEnter={() => window.dispatchEvent(new CustomEvent("zone-hover", { detail: { id, house: null } }))}
      onMouseLeave={() => window.dispatchEvent(new CustomEvent("zone-hover", { detail: null }))}>
      {children}
    </section>
  );
}
