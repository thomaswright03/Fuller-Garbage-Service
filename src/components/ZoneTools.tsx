"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "./Icon";
import { mergeZones, moveClientZone, setZoneCrew, setZoneDay, splitZone } from "@/app/actions";
import { DAYS } from "@/lib/util";

type ZoneLite = { id: number; name: string; n: number; pickup_day: string | null };
type House = { id: number; address: string; name: string; garbage_day: string | null };

function useAct() {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string; ok?: boolean }>, after?: () => void) => start(async () => { setErr(null); const r = await fn(); if (r.error) setErr(r.error); else { after?.(); router.refresh(); } });
  return { err, pending, run };
}

/** "Needs a zone" row: nearby zones (same pickup day first). Over the cap or distance: confirm to override. */
export function PlaceCustomer({ clientId, options }: { clientId: number; options: { id: number; label: string; sameDay: boolean }[] }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const put = (zoneId: number) => start(async () => {
    setErr(null);
    let r = await moveClientZone(clientId, zoneId);
    if (r.error && r.canForce && window.confirm(`${r.error}\n\nPut them in anyway? (owner override)`)) r = await moveClientZone(clientId, zoneId, true);
    if (r.error) setErr(r.error); else router.refresh();
  });
  const same = options.filter((o) => o.sameDay), other = options.filter((o) => !o.sameDay);
  return (
    <div className="flex flex-col items-end gap-1">
      <select aria-label="Assign to zone" disabled={pending} defaultValue="" className="input w-auto max-w-80 py-1.5 text-sm" onChange={(e) => { const v = Number(e.target.value); if (v) put(v); e.target.value = ""; }}>
        <option value="">{pending ? "Saving…" : "Assign to zone…"}</option>
        {same.length > 0 && <optgroup label="Same pickup day">{same.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</optgroup>}
        {other.length > 0 && <optgroup label="Other days (won't fit)">{other.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</optgroup>}
      </select>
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
  return (
    <div className="card space-y-2">
      <h2 className="h2">Merge two zones</h2>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Keep zone" className="input w-auto py-2 text-sm" value={a} onChange={(e) => setA(Number(e.target.value))}><option value={0}>Keep…</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name} ({z.n})</option>)}</select>
        <span className="text-sm text-[var(--muted)]">absorbs</span>
        <select aria-label="Merge in zone" className="input w-auto py-2 text-sm" value={b} onChange={(e) => setB(Number(e.target.value))}><option value={0}>Zone…</option>{zones.filter((z) => z.id !== a).map((z) => <option key={z.id} value={z.id}>{z.name} ({z.n})</option>)}</select>
        <button type="button" disabled={pending || !a || !b} onClick={() => run(() => mergeZones(a, b), () => { setA(0); setB(0); })} className="btn-secondary py-2 text-sm disabled:opacity-50">Merge</button>
      </div>
      {a > 0 && b > 0 && <p className={`text-xs ${total > cap ? "text-red-600" : "text-[var(--muted)]"}`}>Together: {total} / {cap} customers{total > cap ? " · too many" : ""}</p>}
      {err && <p className="text-xs text-red-600">{err}</p>}
    </div>
  );
}
