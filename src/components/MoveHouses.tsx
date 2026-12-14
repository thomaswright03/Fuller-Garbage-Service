"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { moveClients } from "@/app/actions";
import { ZonePicker } from "./ZoneTools";

type House = { id: number; name: string; address: string; lat: number | null; lng: number | null; garbage_day: string | null; zone_id: number };
type Zone = { id: number; name: string; color: string; day: string | null; n: number; center: [number, number] | null };

const mi = (a: [number, number], b: [number, number]) => {
  const r = (x: number) => (x * Math.PI) / 180, R = 3958.8;
  const dLat = r(b[0] - a[0]), dLng = r(b[1] - a[1]);
  return 2 * R * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dLng / 2) ** 2));
};

/**
 * Move any house to another zone: search, filter by zone or day, tick one or many, pick the zone
 * (hover highlights it on the map). One zone per house, so it leaves its old zone. Undo puts them back.
 */
export default function MoveHouses({ houses, zones, cap }: { houses: House[]; zones: Zone[]; cap: number }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [zf, setZf] = useState(0);
  const [df, setDf] = useState("");
  const [sel, setSel] = useState<number[]>([]);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ text: string; undo?: { id: number; zoneId: number | null }[]; error?: boolean } | null>(null);
  // Tapping a dot on the map ticks that house (tap again to untick); ticked houses are ringed on the map.
  useEffect(() => {
    const pick = (e: Event) => {
      const id = (e as CustomEvent<number>).detail;
      setQ(""); setZf(0); setDf("");
      setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
      setTimeout(() => document.getElementById(`house-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 50);
    };
    window.addEventListener("house-pick", pick);
    return () => window.removeEventListener("house-pick", pick);
  }, []);
  useEffect(() => { window.dispatchEvent(new CustomEvent("houses-picked", { detail: sel })); }, [sel]);
  const zoneById = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);
  const days = [...new Set(houses.map((h) => h.garbage_day).filter(Boolean))] as string[];
  const list = houses.filter((h) => (!zf || h.zone_id === zf) && (!df || h.garbage_day === df) && (!q || `${h.address} ${h.name}`.toLowerCase().includes(q.toLowerCase())));
  const picked = houses.filter((h) => sel.includes(h.id));
  const first = picked.find((h) => h.lat != null);
  const options = zones.map((z) => {
    const d = first && z.center ? mi([first.lat!, first.lng!], z.center) : null;
    const sameDay = !z.day || picked.every((h) => !h.garbage_day || h.garbage_day === z.day);
    return { id: z.id, label: z.name, name: z.name, color: z.color, day: z.day, n: z.n, cap, miles: d, sameDay, d: d ?? 99 };
  }).filter((o) => !picked.every((h) => h.zone_id === o.id)).sort((a, b) => Number(b.sameDay) - Number(a.sameDay) || a.d - b.d);

  const move = (zoneId: number) => start(async () => {
    const undo = picked.map((h) => ({ id: h.id, zoneId: h.zone_id }));
    const moves = picked.map((h) => ({ id: h.id, zoneId }));
    let r = await moveClients(moves, true);
    if (r.error && r.dayConflict && window.confirm(`${r.error}\n\nPut ${moves.length === 1 ? "it" : "them"} in anyway? They'll be picked up on the zone's day with the rest of the run.`)) r = await moveClients(moves.slice(r.moved || 0), "day").then((x) => ({ ...x, moved: (r.moved || 0) + (x.moved || 0) }));
    const z = zoneById.get(zoneId);
    if (r.error) setMsg({ text: r.error, error: true, undo: r.moved ? undo.slice(0, r.moved) : undefined });
    else setMsg({ text: `Moved ${moves.length} ${moves.length === 1 ? "house" : "houses"} to ${z?.name}.`, undo });
    setSel([]);
    router.refresh();
  });
  const undo = (u: { id: number; zoneId: number | null }[]) => start(async () => { await moveClients(u, "day"); setMsg({ text: "Undone. They're back where they were." }); router.refresh(); });
  const allOn = list.length > 0 && list.every((h) => sel.includes(h.id));

  return (
    <section className="card space-y-3">
      <div>
        <h2 className="h2">Move houses</h2>
        <p className="text-sm text-[var(--muted)]">Move any house to another zone. Tick one or several (or tap dots on the map), then pick the zone. Hover a zone to see it on the map. A house is only ever in one zone, so it leaves its old one.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-56 py-1.5 text-sm" placeholder="Search address or name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search houses" />
        <select className="input w-auto py-1.5 text-sm" value={zf} onChange={(e) => setZf(Number(e.target.value))} aria-label="Filter by zone"><option value={0}>Every zone</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name} ({z.n})</option>)}</select>
        {days.length > 1 && <select className="input w-auto py-1.5 text-sm" value={df} onChange={(e) => setDf(e.target.value)} aria-label="Filter by pickup day"><option value="">Every day</option>{days.map((d) => <option key={d}>{d}</option>)}</select>}
        <span className="text-xs text-[var(--muted)]">{list.length} houses</span>
      </div>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-xl bg-[var(--surface-2,rgba(0,0,0,.04))] px-3 py-2">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allOn} onChange={() => setSel(allOn ? sel.filter((id) => !list.some((h) => h.id === id)) : [...new Set([...sel, ...list.map((h) => h.id)])])} />{sel.length ? `${sel.length} picked` : "Pick all shown"}</label>
        {sel.length > 0 && <ZonePicker options={options} house={first ? [first.lat!, first.lng!] : null} onPick={move} disabled={pending} placeholder={pending ? "Moving…" : `Move ${sel.length} to zone…`} />}
        {sel.length > 0 && <button type="button" className="text-sm text-[var(--muted)]" onClick={() => setSel([])}>Clear</button>}
      </div>
      {msg && (
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm ${msg.error ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300" : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"}`}>
          <span>{msg.text}</span>
          <span className="flex gap-3">{msg.undo && <button type="button" disabled={pending} className="font-semibold underline" onClick={() => undo(msg.undo!)}>Undo</button>}<button type="button" aria-label="Close" onClick={() => setMsg(null)}>×</button></span>
        </div>
      )}
      <ul className="max-h-[32rem] divide-y divide-[var(--border)] overflow-y-auto">
        {list.slice(0, 300).map((h) => {
          const z = zoneById.get(h.zone_id);
          const on = sel.includes(h.id);
          return (
            <li key={h.id} id={`house-${h.id}`}>
              <label className={`flex cursor-pointer items-center gap-3 px-1 py-2 ${on ? "bg-[var(--surface-2,rgba(0,0,0,.04))]" : ""}`}>
                <input type="checkbox" checked={on} onChange={() => setSel(on ? sel.filter((x) => x !== h.id) : [...sel, h.id])} />
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{h.address.split(",")[0]}</span><span className="block text-xs text-[var(--muted)]">{h.name} · city pickup {h.garbage_day || "unknown"}</span></span>
                <span className="flex min-w-0 max-w-[45%] items-center gap-1.5 text-xs"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: z?.color }} /><span className="truncate">{z?.name}</span></span>
              </label>
            </li>
          );
        })}
      </ul>
      {list.length > 300 && <p className="text-xs text-[var(--muted)]">Showing 300 of {list.length}. Search or filter to narrow it down.</p>}
    </section>
  );
}
