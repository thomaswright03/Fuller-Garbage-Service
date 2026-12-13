"use client";
import { useState, useTransition } from "react";
import Icon from "./Icon";
import { clearRouteOrder, saveRouteOrder } from "@/app/actions";

type Item = { id: number; name: string; address: string; garbage_day: string | null; set: boolean };

/** Drag (or use the arrows) to set the walking order for a zone. The crew's run follows it. */
export default function RouteOrder({ zoneId, items: initial }: { zoneId: number; items: Item[] }) {
  const [items, setItems] = useState(initial);
  const [drag, setDrag] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useTransition();
  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    setItems(next);
    setDirty(true);
    setMsg(null);
  };
  return (
    <div className="space-y-3">
      <ol className="card p-0 divide-y divide-[var(--border)] overflow-hidden">
        {items.map((it, i) => (
          <li key={it.id} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => { e.preventDefault(); if (drag != null && drag !== i) { move(drag, i); setDrag(i); } }} onDragEnd={() => setDrag(null)}
            className={`flex items-center gap-3 px-3 py-2.5 bg-[var(--surface)] ${drag === i ? "opacity-60 ring-2 ring-[var(--accent)] ring-inset" : ""}`}>
            <span className="cursor-grab text-[var(--muted)] select-none" aria-hidden>⋮⋮</span>
            <span className="grid place-items-center h-7 w-7 shrink-0 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-xs font-bold num">{i + 1}</span>
            <div className="min-w-0 flex-1"><div className="font-medium truncate">{it.address}</div><div className="text-xs text-[var(--muted)] truncate">{it.name}{it.garbage_day ? ` · ${it.garbage_day}` : ""}</div></div>
            <div className="flex gap-1">
              <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move ${it.address} up`} className="grid place-items-center h-8 w-8 rounded-lg hover:bg-[var(--surface-2)] disabled:opacity-30"><Icon name="arrowUp" size={15} /></button>
              <button type="button" onClick={() => move(i, i + 1)} disabled={i === items.length - 1} aria-label={`Move ${it.address} down`} className="grid place-items-center h-8 w-8 rounded-lg hover:bg-[var(--surface-2)] disabled:opacity-30"><Icon name="arrowDown" size={15} /></button>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={pending || !dirty} onClick={() => start(async () => { await saveRouteOrder(zoneId, items.map((x) => x.id)); setDirty(false); setMsg("Saved. The crew's run follows this order now."); })} className="btn-primary py-2 disabled:opacity-50">{pending ? "Saving…" : "Save order"}</button>
        <button type="button" disabled={pending} onClick={() => start(async () => { await clearRouteOrder(zoneId); setDirty(false); setMsg("Cleared. Back to one side of the street, then the other."); })} className="btn-secondary py-2">Let the app decide</button>
        {msg && <span className="text-sm text-[var(--accent-text)]">{msg}</span>}
      </div>
    </div>
  );
}
