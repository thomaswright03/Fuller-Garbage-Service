"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "./Icon";
import { TZ, colorName } from "@/lib/util";
import ZonesOverviewMap from "./ZonesOverviewMap";
import Link from "next/link";
import { addTestCustomers, applyZoning, clearTestData, previewZoning, saveKnockStreets, undoZoning, type Method, type Preview } from "@/app/zoneTest";
import { ask } from "@/components/Ask";

/**
 * Test zoning: drop random customers on real Arcadia houses, let "Suggest zones" group them with the
 * zone rules (cap, distance, pickup day, one zone per house, no crossing major roads or canals),
 * preview the result on the map, then apply or throw it away. Rules here only affect the test run.
 */
export default function ZoneTestPanel({ real = false, orTools = true, minSize = 5, cap, maxMiles, testCount, demoCount, unzonedReal, streets, lastRun = null, totalCustomers = 0, noLocation = 0 }: { real?: boolean; orTools?: boolean; minSize?: number; cap: number; maxMiles: number; testCount: number; demoCount: number; unzonedReal: number; streets: { name: string; houses: number }[]; /** Real run: the last saved run, while it can still be undone. */ lastRun?: { at: string; zones: number; houses: number } | null; totalCustomers?: number; noLocation?: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [count, setCount] = useState(100);
  const [radius, setRadius] = useState(1);
  const [rules, setRules] = useState({ cap, maxMiles, minSize, includeReal: false, fill: true, real });
  const [previews, setPreviews] = useState<Partial<Record<Method, Preview>>>({});
  const [method, setMethod] = useState<Method>("street");
  const preview = previews[method] || null;
  const setPreview = (p: null) => { void p; setPreviews({}); };
  const [running, setRunning] = useState<Method | null>(null);
  const run = (m: Method) => start(async () => { setMsg(null); setRunning(m); const r = await previewZoning(rules, m); setRunning(null); if (r.error) setMsg({ error: r.error }); setPreviews((x) => ({ ...x, [m]: r })); setMethod(m); });
  const stats = (p?: Preview) => {
    if (!p) return null;
    const f = p.zones.map((z) => z.n), placedN = f.reduce((a, b) => a + b, 0) + p.joins.reduce((a, j) => a + j.n, 0);
    return { zones: p.zones.length, placed: `${placedN} / ${p.considered}`, sizes: f.length ? `${Math.min(...f)} / ${(f.reduce((a, b) => a + b, 0) / f.length).toFixed(1)} / ${Math.max(...f)}` : "–", span: f.length ? `${(p.zones.reduce((a, z) => a + z.span, 0) / f.length).toFixed(2)} mi` : "–", need: p.needs.reduce((a, n) => a + n.n, 0), full: p.zones.filter((z) => z.n >= rules.cap).length, over: p.zones.filter((z) => z.span > rules.maxMiles).length, secs: `${p.seconds}s` };
  };
  const cmp = { street: stats(previews.street), ortools: stats(previews.ortools) };
  const [alsoDemo, setAlsoDemo] = useState(false);
  const [onStreets, setOnStreets] = useState(true);
  const [editStreets, setEditStreets] = useState(false);
  const [streetText, setStreetText] = useState(streets.map((s) => s.name).join("\n"));
  const totalHouses = streets.reduce((a, s) => a + s.houses, 0);

  const act = (fn: () => Promise<{ ok?: string; error?: string }>, after?: () => void) =>
    start(async () => { setMsg(null); const r = await fn(); setMsg(r); if (!r.error) { after?.(); router.refresh(); } });

  const mapZones = useMemo(() => (preview?.zones || []).map((z, i) => ({ id: -1 - i, name: z.name, color: z.color, polygon: z.polygon, label: `(${colorName(z.color)}) ${z.name} · ${z.day.slice(0, 3)} ${z.n}/${rules.cap}`, title: `(${colorName(z.color)}) ${z.name} · ${z.day} · ${z.span} mi end to end`, day: z.day, lines: z.lines })), [preview, rules.cap]);
  const mapPins = useMemo(() => [
    ...(preview?.zones || []).flatMap((z) => z.pins.map(([lat, lng]) => ({ lat, lng, color: z.color, title: z.name, day: z.day }))),
    ...(preview?.needPins || []).map((p) => ({ lat: p.lat, lng: p.lng, color: "#dc2626", title: `Needs a zone: ${p.reason}` })),
  ], [preview]);
  const fills = (preview?.zones || []).map((z) => z.n);
  const placed = fills.reduce((a, b) => a + b, 0) + (preview?.joins || []).reduce((a, j) => a + j.n, 0);
  const waiting = (preview?.needs || []).reduce((a, n) => a + n.n, 0);
  const num = (v: string, d: number) => (v === "" || Number.isNaN(Number(v)) ? d : Number(v));

  return (
    <section className={`card space-y-4 ${real ? "" : "border-dashed"}`}>
      {real ? (
        <div>
          <h2 className="h2 flex items-center gap-2"><Icon name="sparkle" size={18} />Step 1 · Run zoning</h2>
          {totalCustomers === 0 ? <p className="text-sm text-[var(--muted)]">No customers yet. Once your door knockers sign people up, come back here and they&apos;ll be grouped into zones of {cap}.</p>
            : unzonedReal === 0 ? <p className="text-sm text-[var(--muted)]">{noLocation > 0 ? "Every customer on the map" : "Every customer"} is already in a zone, so there&apos;s nothing to group. Come back when new customers sign up.{noLocation > 0 ? ` ${noLocation} ${noLocation === 1 ? "house isn't" : "houses aren't"} on the map yet: fix ${noLocation === 1 ? "it" : "them"} in Step 2.` : ""}</p>
            : <p className="text-sm text-[var(--muted)]">Groups the {unzonedReal} {unzonedReal === 1 ? "customer" : "customers"} without a zone into zones of up to {cap}, street by street. You see a preview before anything is saved. Houses already in a zone never move.</p>}
        </div>
      ) : (
      <div>
        <h2 className="h2 flex items-center gap-2"><Icon name="sparkle" size={18} />Test zoning</h2>
        <p className="text-sm text-[var(--muted)]">Try the zone rules on pretend customers at real Arcadia houses. Nothing here touches Settings, and real customers already in a zone are never moved.</p>
      </div>
      )}

      {!real && <>
      <div className="rounded-xl bg-[var(--surface-2,rgba(0,0,0,.03))] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold">Knock streets <span className="font-normal text-[var(--muted)]">· {streets.length} streets, {totalHouses} real houses</span></div>
          <button type="button" className="text-sm font-semibold text-[var(--accent-text)]" onClick={() => setEditStreets(!editStreets)}>{editStreets ? "Close" : "Edit"}</button>
        </div>
        {editStreets ? (
          <div className="space-y-2">
            <textarea className="input min-h-48 font-mono text-sm" value={streetText} onChange={(e) => setStreetText(e.target.value)} aria-label="Knock streets, one per line" />
            <button type="button" className="btn-primary py-2" disabled={pending} onClick={() => act(() => saveKnockStreets(streetText), () => setEditStreets(false))}>Save streets</button>
            <p className="text-xs text-[var(--muted)]">One street per line, like E Exeter Blvd or N 61st St. These are highlighted yellow on the knock map and turf map.</p>
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">{streets.map((s) => <span key={s.name} className={`pill text-xs ${s.houses ? "" : "bg-red-100 text-red-700"}`}>{s.name} · {s.houses}</span>)}</div>
        )}
      </div>

      <div className="rounded-xl bg-[var(--surface-2,rgba(0,0,0,.03))] p-3 space-y-2">
        <div className="text-sm font-semibold">1. Add test customers <span className="font-normal text-[var(--muted)]">· {testCount} now</span></div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-[var(--muted)]">How many<input type="number" min={1} max={1000} className="input w-24 py-1.5" value={count} onChange={(e) => setCount(num(e.target.value, 100))} /></label>
          {!onStreets && <label className="text-xs text-[var(--muted)]">Within (miles of 5240 E Lafayette)<input type="number" min={0.1} max={2} step={0.1} className="input w-24 py-1.5" value={radius} onChange={(e) => setRadius(num(e.target.value, 1))} /></label>}
          <button type="button" className="btn-secondary py-2" disabled={pending} onClick={() => act(() => addTestCustomers(count, radius, onStreets), () => setPreview(null))}>Add test customers</button>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" checked={onStreets} onChange={() => setOnStreets(true)} />Only on the knock streets</label>
          <label className="flex items-center gap-2"><input type="radio" checked={!onStreets} onChange={() => setOnStreets(false)} />Anywhere within a radius</label>
        </div>
        <p className="text-xs text-[var(--muted)]">Random real houses (OpenStreetMap), not picked by zone. Pickup day by area (Tue NE, Wed NW, Thu SW, Fri SE) with about 1 in 8 on a different day.</p>
      </div>

      </>}

      {real && unzonedReal > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-primary py-2" disabled={pending} onClick={() => run("street")}>{running ? "Working…" : preview ? "Run again" : "Run zoning"}</button>
          <span className="text-xs text-[var(--muted)]">Rules: up to {cap} houses, at least {minSize}, about {maxMiles} mi across. <Link href="/owner/settings" className="font-semibold text-[var(--accent-text)]">Change in Settings</Link></span>
        </div>
      )}
      {real && lastRun && !preview && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--surface-2,rgba(0,0,0,.03))] p-3 text-sm">
          <span>Last save: {lastRun.zones} {lastRun.zones === 1 ? "zone" : "zones"} with {lastRun.houses} {lastRun.houses === 1 ? "house" : "houses"}, {new Date(lastRun.at).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: TZ })}.</span>
          <button type="button" className="btn-secondary py-1.5 text-sm" disabled={pending} onClick={async () => { if (await ask(`Undo the last save? Its ${lastRun.zones} ${lastRun.zones === 1 ? "zone is" : "zones are"} removed (with any crew on them) and ${lastRun.houses} ${lastRun.houses === 1 ? "house goes" : "houses go"} back to needing a zone.`, { yes: "Undo" })) act(() => undoZoning()); }}>Undo</button>
        </div>
      )}

      {!real && <div className="rounded-xl bg-[var(--surface-2,rgba(0,0,0,.03))] p-3 space-y-2">
        <div className="text-sm font-semibold">2. Run zoning</div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-[var(--muted)]">Max customers<input type="number" min={1} max={500} className="input w-20 py-1.5" value={rules.cap} onChange={(e) => setRules({ ...rules, cap: num(e.target.value, cap) })} /></label>
          <label className="text-xs text-[var(--muted)]">{rules.fill ? "Distance goal (mi)" : "Max miles across"}<input type="number" min={0.05} max={5} step={0.05} className="input w-20 py-1.5" value={rules.maxMiles} onChange={(e) => setRules({ ...rules, maxMiles: num(e.target.value, maxMiles) })} /></label>
          {<label className="text-xs text-[var(--muted)]">Smallest zone<input type="number" min={1} max={50} className="input w-20 py-1.5" value={rules.minSize} onChange={(e) => setRules({ ...rules, minSize: num(e.target.value, 3) })} /></label>}
          <button type="button" className="btn-primary py-2" disabled={pending} onClick={() => run("street")}>{running === "street" ? "Working…" : "Run zoning (street)"}</button>
          {orTools && <button type="button" className="btn-secondary py-2" disabled={pending} onClick={() => run("ortools")}>{running === "ortools" ? "OR-Tools thinking (~10s)…" : "Run zoning (OR-Tools)"}</button>}
        </div>
        {!real && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={rules.includeReal} onChange={(e) => setRules({ ...rules, includeReal: e.target.checked })} />Also place real customers who have no zone ({unzonedReal})</label>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={rules.fill} onChange={(e) => setRules({ ...rules, fill: e.target.checked })} />Fill every zone to {rules.cap} (pay is per zone). One leftover zone per pickup day (at least {rules.minSize} houses; it borrows from the zone next to it).</label>
        <p className="text-xs text-[var(--muted)]">{rules.fill ? "Each pickup day's houses are put in one walking order (street by street; OR-Tools finds the shortest walk) and cut every " + rules.cap + " houses. Distance is a goal: zones over it get a warning instead of being refused. " : ""}Builds zones street by street: each street&apos;s houses in order, cut into stretches of up to the max, then short stretches joined to nearby streets with the same pickup day. Zones never cross Camelback, Indian School, 44th, 52nd, 56th St or the canals. Houses inside an existing zone can only join that zone.</p>
      </div>}

      {!real && (cmp.street || cmp.ortools) && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Which result to show">
            {(["street", "ortools"] as Method[]).filter((m) => previews[m]).map((m) => (
              <button key={m} type="button" role="tab" aria-selected={method === m} onClick={() => setMethod(m)} className={`pill text-xs font-semibold ${method === m ? "bg-[var(--accent)] text-white" : "bg-[var(--surface-2,rgba(0,0,0,.05))]"}`}>Show {m === "street" ? "street method" : "OR-Tools"}</button>
            ))}
          </div>
          {cmp.street && cmp.ortools && (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-[var(--muted)]"><th className="py-1 pr-3">Same houses, same rules</th><th className="pr-3">Street method</th><th>OR-Tools</th></tr></thead>
              <tbody>
                {([["Zones made", "zones"], ["Placed", "placed"], ["Smallest / average / biggest", "sizes"], ["Full zones (at the max)", "full"], ["Zones over the distance goal", "over"], ["Average end to end", "span"], ["Need a zone", "need"], ["Time to run", "secs"]] as const).map(([label, k]) => (
                  <tr key={k} className="border-t border-[var(--border)]"><td className="py-1.5 pr-3 text-[var(--muted)]">{label}</td><td className="pr-3 num font-medium">{cmp.street![k]}</td><td className="num font-medium">{cmp.ortools![k]}</td></tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>
      )}

      {preview && (
        <div className="space-y-3">
          <ZonesOverviewMap zones={mapZones} pins={mapPins} />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div className="stat-tile px-2 py-2"><div className="text-xl font-bold num">{preview.zones.length}</div><div className="text-xs text-[var(--muted)]">zones made</div></div>
            <div className="stat-tile px-2 py-2"><div className="text-xl font-bold num">{placed} / {preview.considered}</div><div className="text-xs text-[var(--muted)]">placed</div></div>
            <div className="stat-tile px-2 py-2"><div className="text-xl font-bold num">{fills.length ? `${Math.min(...fills)}–${Math.max(...fills)}` : "–"}</div><div className="text-xs text-[var(--muted)]">per zone (avg {fills.length ? (placed && fills.reduce((a, b) => a + b, 0) / fills.length).toFixed(1) : "–"})</div></div>
            <div className={`stat-tile px-2 py-2 ${waiting ? "text-red-600" : ""}`}><div className="text-xl font-bold num">{waiting}</div><div className="text-xs text-[var(--muted)]">need a zone</div></div>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-[var(--muted)]"><th className="py-1 pr-3">Zone (street · house numbers)</th><th className="pr-3">Day</th><th className="pr-3">Houses</th><th className="pr-3">End to end</th><th>Streets</th></tr></thead>
            <tbody>{preview.zones.map((z) => (
              <tr key={z.name} className="border-t border-[var(--border)]">
                <td className="py-1.5 pr-3 font-medium"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: z.color }} />({colorName(z.color)}) {z.name}</td>
                <td className="pr-3">{z.day.slice(0, 3)}</td>
                <td className="pr-3 num">{z.n >= rules.cap ? <span className="pill bg-emerald-100 text-emerald-800 text-xs font-semibold">{z.n}/{rules.cap}</span> : <span className="pill bg-amber-100 text-amber-800 text-xs font-semibold">{z.n}/{rules.cap} leftover</span>}</td>
                <td className="pr-3 num">{z.span} mi{z.span > rules.maxMiles && <span className="ml-1.5 pill bg-red-100 text-red-700 text-xs">over {rules.maxMiles}</span>}</td>
                <td className="text-[var(--muted)]">{z.streets.join(", ")}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {preview.joins.length > 0 && <p className="text-sm">Joined existing zones: {preview.joins.map((j) => `${j.zoneName} +${j.n}`).join(", ")}</p>}
          {preview.needs.length > 0 && (
            <div className="text-sm"><div className="font-semibold text-red-600">Why {waiting} need a zone</div>
              <ul className="list-disc pl-5">{preview.needs.map((n) => <li key={n.reason}>{n.n} · {n.reason}</li>)}</ul></div>
          )}
          <div className="flex gap-2">
            <button type="button" className="btn-primary py-2" disabled={pending} onClick={() => act(() => applyZoning(rules, method === "ortools" ? { runs: preview.runs, unplaced: preview.unplaced } : null), () => setPreview(null))}>{real ? (preview.zones.length ? `Save ${preview.zones.length === 1 ? "this zone" : `these ${preview.zones.length} zones`}` : "Save") : `Apply ${method === "ortools" ? "OR-Tools" : "street"} zones`}</button>
            <button type="button" className="btn-secondary py-2" disabled={pending} onClick={() => setPreview(null)}>Discard</button>
          </div>
          {real ? <p className="text-xs text-[var(--muted)]">Nothing is saved until you tap Save. You can undo a save for a day. Next: place any stragglers (Step 2) and assign crew (Step 3).</p> : <p className="text-xs text-[var(--muted)]">Apply replaces the earlier test zones with these.{rules.includeReal ? " Real customers without a zone get placed too." : " Only test customers are placed."}</p>}
        </div>
      )}

      {!real && <div className="rounded-xl bg-[var(--surface-2,rgba(0,0,0,.03))] p-3 space-y-2">
        <div className="text-sm font-semibold">3. Clear test data</div>
        {demoCount > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={alsoDemo} onChange={(e) => setAlsoDemo(e.target.checked)} />Also remove the {demoCount} pretend door-knocking customers (changes the demo leaderboard and payouts)</label>}
        <button type="button" className="btn-secondary py-2 text-red-600" disabled={pending} onClick={async () => { if (await ask(`Remove all test customers and test zones${alsoDemo ? ` and ${demoCount} pretend door-knocking customers` : ""}?`, { yes: "Remove", danger: true })) act(() => clearTestData(alsoDemo), () => setPreview(null)); }}>Clear test data</button>
      </div>}

      {msg?.ok && <p className="text-sm font-medium text-emerald-700">{msg.ok}</p>}
      {msg?.error && <p className="text-sm font-medium text-red-600">{msg.error}</p>}
    </section>
  );
}
