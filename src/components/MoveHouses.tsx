"use client";
import { useEffect, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { moveClients } from "@/app/actions";
import { ZonePicker } from "./ZoneTools";
import { ask } from "@/components/Ask";

type House = { id: number; name: string; address: string; lat: number | null; lng: number | null; garbage_day: string | null; zone_id: number | null };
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
export default function MoveHouses({ houses, zones, cap, minSize = 5 }: { houses: House[]; zones: Zone[]; cap: number; minSize?: number }) {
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
    // Warn if this leaves a zone under the smallest size.
    const left = zones.map((z) => ({ z, n: z.n - picked.filter((h) => h.zone_id === z.id && z.id !== zoneId).length })).filter((x) => x.n < minSize && x.n < x.z.n);
    if (left.length && !(await ask(`This leaves ${left.map((x) => `${x.z.name} with ${x.n}`).join(" and ")} ${left.length === 1 ? "house" : "houses"} (smallest zone is ${minSize}). Move anyway?`, { yes: "Move anyway" }))) return;
    let r = await moveClients(moves, true);
    if (r.error && r.dayConflict && (await ask(`${r.error}\n\nPut ${moves.length === 1 ? "it" : "them"} in anyway? They'll be picked up on the zone's day with the rest of the run.`, { yes: "Put in anyway" }))) r = await moveClients(moves.slice(r.moved || 0), "day").then((x) => ({ ...x, moved: (r.moved || 0) + (x.moved || 0) }));
    const z = zoneById.get(zoneId);
    if (r.error) setMsg({ text: r.error, error: true, undo: r.moved ? undo.slice(0, r.moved) : undefined });
    else setMsg({ text: `Moved ${moves.length} ${moves.length === 1 ? "house" : "houses"} to ${z?.name}.`, undo });
    setSel([]);
    router.refresh();
  });
  const undo = (u: { id: number; zoneId: number | null }[]) => start(async () => { await moveClients(u, "day"); setMsg({ text: "Undone. They're back where they were." }); router.refresh(); });
  const [closed, setClosed] = useState<number[]>([]);
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const [onlyStragglers, setOnlyStragglers] = useState(false);
  const shownList = list.filter((h) => !onlyStragglers || h.zone_id == null);
  const groups = [...(shownList.some((h) => h.zone_id == null) ? [{ z: null as Zone | null, hs: shownList.filter((h) => h.zone_id == null) }] : []),
    ...zones.map((z) => ({ z: z as Zone | null, hs: shownList.filter((h) => h.zone_id === z.id) })).filter((g) => g.hs.length)];
  const hover = (id: number | null) => window.dispatchEvent(new CustomEvent("house-hover", { detail: id }));
  const toggle = (ids: number[], on: boolean) => setSel((s) => (on ? [...new Set([...s, ...ids])] : s.filter((x) => !ids.includes(x))));
  const chip = (on: boolean) => `pill text-xs font-semibold transition-colors ${on ? "bg-[var(--accent)] text-white" : "bg-[var(--surface-2,rgba(0,0,0,.05))] hover:bg-[var(--border)]"}`;
  const tick = (on: boolean) => (
    <span aria-hidden className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 transition-colors ${on ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-[var(--border)] bg-[var(--surface)]"}`}>
      {on && <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
    </span>
  );

  return (
    <section className="card space-y-4">
      <div>
        <h2 className="h2">Move houses</h2>
        <p className="text-sm text-[var(--muted)]">Pick houses here or tap their dots on the map, then move them to another zone. A house is only in one zone, so it leaves its old one.</p>
      </div>

      <div className="space-y-2">
        <div className="relative">
          <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <input className="input w-full py-2 pl-9 text-sm" placeholder="Search address or name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search houses" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={chip(!df && !onlyStragglers)} onClick={() => { setDf(""); setOnlyStragglers(false); }}>All</button>
          {days.map((d) => <button key={d} type="button" className={chip(df === d)} onClick={() => setDf(df === d ? "" : d)}>{d.slice(0, 3)}</button>)}
          {houses.some((h) => h.zone_id == null) && <button type="button" className={chip(onlyStragglers)} onClick={() => setOnlyStragglers(!onlyStragglers)}>Stragglers only</button>}
          {zf > 0 && <button type="button" className={chip(true)} onClick={() => setZf(0)}>{zoneById.get(zf)?.name} ×</button>}
        </div>
      </div>

      {groups.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[var(--border)] px-4 py-8 text-center">
          <div className="text-sm font-semibold">No houses match</div>
          <div className="mt-1 text-xs text-[var(--muted)]">Try another search or tap All.</div>
        </div>
      )}

      <div className="space-y-3">
        {groups.map(({ z, hs }) => {
          const key = z?.id ?? 0, isClosed = closed.includes(key), ids = hs.map((h) => h.id), allOn = ids.every((id) => sel.includes(id));
          const color = z?.color || "#dc2626", full = z ? z.n >= cap : false;
          return (
            <div key={key} className="overflow-hidden rounded-2xl border border-[var(--border)]">
              <div className="flex items-center gap-3 bg-[var(--surface-2,rgba(0,0,0,.03))] px-3 py-2.5">
                <button type="button" onClick={() => toggle(ids, !allOn)} aria-label={`Select all in ${z?.name || "Needs a zone"}`}>{tick(allOn)}</button>
                <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setClosed(isClosed ? closed.filter((x) => x !== key) : [...closed, key])} aria-expanded={!isClosed}
                  onMouseEnter={() => z && window.dispatchEvent(new CustomEvent("zone-hover", { detail: { id: z.id, house: null } }))} onMouseLeave={() => z && window.dispatchEvent(new CustomEvent("zone-hover", { detail: null }))}>
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: color }} />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{z?.name || "Needs a zone"}</span>
                  {z && <span className="pill hidden text-xs font-semibold bg-[var(--surface)] sm:inline">{z.day ? z.day.slice(0, 3) : "Any"}</span>}
                  {z && <span className="flex items-center gap-1.5"><span className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-[var(--border)] sm:block"><span className={`block h-full rounded-full ${z.n > cap ? "bg-red-500" : full ? "bg-amber-500" : "bg-[var(--accent)]"}`} style={{ width: `${Math.min(100, (z.n / cap) * 100)}%` }} /></span><span className={`text-xs num ${z.n > cap ? "font-semibold text-red-600" : "text-[var(--muted)]"}`}>{z.n}/{cap}</span></span>}
                  {!z && <span className="text-xs font-semibold text-red-600">{hs.length}</span>}
                  <svg viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 text-[var(--muted)] transition-transform ${isClosed ? "-rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
                </button>
              </div>
              {!isClosed && (
                <ul className="space-y-1 p-1.5">
                  {hs.slice(0, 200).map((h) => {
                    const on = sel.includes(h.id);
                    return (
                      <li key={h.id} id={`house-${h.id}`}>
                        <button type="button" onClick={() => toggle([h.id], !on)} onMouseEnter={() => hover(h.id)} onMouseLeave={() => hover(null)} aria-pressed={on}
                          className={`flex w-full items-center gap-3 rounded-xl border-l-4 px-2.5 py-2 text-left transition-colors ${on ? "bg-[color-mix(in_srgb,var(--accent)_14%,var(--surface))]" : "hover:bg-[var(--surface-2,rgba(0,0,0,.04))]"}`} style={{ borderLeftColor: color }}>
                          {tick(on)}
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--surface-2,rgba(0,0,0,.05))] text-xs font-bold text-[var(--text-2)]">{(h.name || h.address).trim().charAt(0).toUpperCase()}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">{h.address.split(",")[0]}</span>
                            <span className="block truncate text-xs text-[var(--muted)]">{h.name} · city pickup {h.garbage_day ? h.garbage_day.slice(0, 3) : "?"}{z?.day && h.garbage_day && z.day !== h.garbage_day ? ` · runs ${z.day.slice(0, 3)}` : ""}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                  {hs.length > 200 && <li className="px-3 py-1 text-xs text-[var(--muted)]">Showing 200 of {hs.length}. Search to narrow it down.</li>}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {/* In a portal: the card's styles would otherwise pin these to the card instead of the screen. */}
      {mounted && createPortal(<>
      <div className={`fixed bottom-20 md:bottom-4 left-1/2 md:left-[calc(50%+7.5rem)] z-[1100] w-[min(40rem,calc(100vw-1.5rem))] -translate-x-1/2 transition-all duration-200 ${sel.length ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0"}`}>
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 shadow-xl">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{sel.length} selected</span>
            <span className="block truncate text-xs text-[var(--muted)]">{picked.slice(0, 3).map((h) => h.address.split(",")[0]).join(", ")}{picked.length > 3 ? ` +${picked.length - 3} more` : ""}</span>
          </span>
          <ZonePicker options={options} house={first ? [first.lat!, first.lng!] : null} onPick={move} disabled={pending || !sel.length} placeholder={pending ? "Moving…" : "Move to zone…"} />
          <button type="button" className="text-sm font-semibold text-[var(--muted)]" onClick={() => setSel([])}>Clear</button>
        </div>
      </div>

      {msg && !sel.length && (
        <div className={`fixed bottom-20 md:bottom-4 left-1/2 md:left-[calc(50%+7.5rem)] z-[1100] flex w-[min(40rem,calc(100vw-1.5rem))] -translate-x-1/2 flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-sm shadow-xl ${msg.error ? "bg-[color-mix(in_srgb,#dc2626_14%,var(--surface))] text-red-600" : "bg-[color-mix(in_srgb,var(--accent)_16%,var(--surface))] text-[var(--text)]"}`}>
          <span>{msg.text}</span>
          <span className="flex gap-3">{msg.undo && <button type="button" disabled={pending} className="font-semibold underline" onClick={() => undo(msg.undo!)}>Undo</button>}<button type="button" aria-label="Close" onClick={() => setMsg(null)}>×</button></span>
        </div>
      )}
      </>, document.body)}
    </section>
  );
}
