import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { miles, spanMiles, zoneRules } from "@/lib/zones";
import { colorName, streetOrder, type LatLng } from "@/lib/util";
import Icon from "@/components/Icon";
import ZonesOverviewMap from "@/components/ZonesOverviewMap";
import { HoverZone, MergeZones, PlaceCustomer, SplitZone, ZoneCrew, ZoneDay } from "@/components/ZoneTools";
import ZoneMiniMap from "@/components/ZoneMiniMap";
import ZoneTestPanel from "@/components/ZoneTestPanel";
import MoveHouses from "@/components/MoveHouses";
import { orToolsReady } from "@/app/zoneTest";
import { houseCounts, knockStreetNames } from "@/lib/knockStreets";
import { ownerSettings } from "@/lib/owner";


type Zone = { id: number; name: string; color: string; polygon: LatLng[]; pickup_day: string | null; lines: LatLng[][] | null };
type C = { id: number; name: string; address: string; lat: number | null; lng: number | null; cans: number; garbage_day: string | null; zone_id: number | null };

/** Zones: one zone = one pickup day = one curb run + one back-up run. Capped by customers and by size. */
export default async function ZonesStep({ step }: { step: 1 | 2 | 3 }) {
  await requireOwner();
  const sql = await db();
  const { cap, maxMiles, minSize } = await zoneRules();
  const runPay = (await ownerSettings()).zone_run_pay;
  const orTools = await orToolsReady();
  // Every zone is listed with its map color first, e.g. "(Teal) Calle del Norte 5103–5330".
  const zones = (await sql<Zone[]>`select id, name, color, polygon, pickup_day, lines from zones order by name`).map((z) => ({ ...z, name: `(${colorName(z.color)}) ${z.name}` }));
  const clients = await sql<C[]>`select id, name, address, lat, lng, cans, garbage_day, zone_id from clients where status <> 'cancelled' order by coalesce(start_date, created_at::date) desc, id desc`;
  const crew = await sql<{ id: number; name: string }[]>`select id, name from users where active and role = 'employee' order by name`;
  const links = await sql<{ zone_id: number; user_id: number }[]>`select zone_id, user_id from employee_zones`;
  // Average minutes between Done taps on the same run in each zone (last 30 days). Fallback 1.5 min a stop.
  const pace = await sql<{ zone_id: number; mins: number }[]>`
    with t as (
      select c.zone_id, extract(epoch from s.created_at - lag(s.created_at) over (partition by s.user_id, s.service_date, s.kind order by s.created_at)) / 60 as gap
      from services s join clients c on c.id = s.client_id
      where s.status = 'done' and s.service_date >= current_date - 30 and c.zone_id is not null)
    select zone_id, avg(gap)::float as mins from t where gap between 0.2 and 15 group by zone_id`;

  const cards = zones.map((z) => {
    const mine = clients.filter((c) => c.zone_id === z.id);
    const pts = mine.filter((c) => c.lat != null).map((c) => [c.lat!, c.lng!] as LatLng);
    const per = pace.find((p) => p.zone_id === z.id)?.mins ?? 1.5;
    const days = [...new Set(mine.map((c) => c.garbage_day).filter(Boolean))] as string[];
    return { z, mine: streetOrder(mine), n: mine.length, cans: mine.reduce((a, c) => a + c.cans, 0), span: spanMiles(pts), mins: Math.round(mine.length * per), measured: pace.some((p) => p.zone_id === z.id), crewIds: links.filter((l) => l.zone_id === z.id).map((l) => l.user_id), days };
  });
  const sorted = [...cards].map((c) => c.n).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const needs = clients.filter((c) => c.zone_id == null);
  // Zone centers for "nearby zones" in Step 2.
  const centers = new Map(cards.map((c) => {
    const p = c.mine.filter((m) => m.lat != null).map((m) => [m.lat!, m.lng!] as LatLng);
    const pts = p.length ? p : c.z.polygon || [];
    return [c.z.id, pts.length ? ([pts.reduce((a, x) => a + x[0], 0) / pts.length, pts.reduce((a, x) => a + x[1], 0) / pts.length] as LatLng) : null];
  }));
  const optionsFor = (h: C) => cards.map((c) => {
    const day = c.z.pickup_day || c.days[0] || null;
    const ctr = centers.get(c.z.id);
    const d = ctr && h.lat != null ? miles([h.lat, h.lng!], ctr) : null;
    return { id: c.z.id, sameDay: !day || !h.garbage_day || day === h.garbage_day, d: d ?? 99, miles: d, name: c.z.name, color: c.z.color, day, n: c.n, cap, label: `${c.z.name} · ${day ? day.slice(0, 3) : "any day"} · ${c.n}/${cap}${c.n >= cap ? " full" : ""}${d != null ? ` · ${d.toFixed(2)} mi` : ""}` };
  }).sort((a, b) => Number(b.sameDay) - Number(a.sameDay) || a.d - b.d).slice(0, 12);
  const noCrew = cards.filter((c) => c.crewIds.length === 0).length;
  const lite = cards.map((c) => ({ id: c.z.id, name: c.z.name, n: c.n, pickup_day: c.z.pickup_day || c.days[0] || null, color: c.z.color }));
  const short = (d: string | null) => (d ? d.slice(0, 3) : "any day");
  // Map labels stay short, e.g. "B5 · Tue 6/20" or "Tue-3 · 6/20".
  const code = (name: string) => { const n = name.replace(/\s*\(demo\)\s*/i, "").replace(/^Arcadia /, ""); return n.length > 22 ? `${n.slice(0, 21)}…` : n; };
  const label = (name: string, day: string | null, n: number) => { const d = short(day); return `${code(name)} · ${name.includes(d) ? "" : `${d} `}${n}/${cap}`; };
  const counts = (await sql<{ test: number; demo: number }[]>`select count(*) filter (where notes in ('zone-test', 'demo-zoning'))::int as test, count(*) filter (where notes in ('demo-leaderboard', 'demo-seed'))::int as demo from clients`)[0];
  const unzonedReal = (await sql<{ n: number }[]>`select count(*)::int as n from clients where zone_id is null and status <> 'cancelled' and lat is not null and coalesce(notes, '') not like 'demo-%' and coalesce(notes, '') <> 'zone-test'`)[0].n;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="h1">Zones · {["Run zoning", "Stragglers & moves", "Assign crew"][step - 1]}</h1>
          <p className="muted">Each zone is one pickup day: one curb run and one back-up run. Up to {cap} customers and {maxMiles} mi across, ${runPay} crew pay per run (change these in Settings). A house is in one zone only.</p>
        </div>
        {step === 1 && <Link href="/owner/zones/map" className="btn-secondary py-2"><Icon name="map" size={16} />Draw or edit outlines</Link>}
      </div>

      <ol className="grid grid-cols-3 gap-2 text-sm">
        {[
          { n: 1, href: "/owner/zones/run", t: "Run zoning", d: `${cards.length} ${cards.length === 1 ? "zone" : "zones"} saved`, warn: false },
          { n: 2, href: "/owner/zones/stragglers", t: "Stragglers & moves", d: needs.length ? `${needs.length} ${needs.length === 1 ? "straggler" : "stragglers"}` : "Everyone has a zone", warn: needs.length > 0 },
          { n: 3, href: "/owner/zones/crew", t: "Assign crew", d: !cards.length ? "No zones yet" : noCrew ? `${noCrew} ${noCrew === 1 ? "zone" : "zones"} with nobody` : "Every zone has crew", warn: noCrew > 0 },
        ].map((x) => (
          <li key={x.n}><Link href={x.href} aria-current={x.n === step ? "step" : undefined} className={`card block h-full p-2.5 sm:p-3 hover:bg-[var(--surface-2)] ${x.n === step ? "ring-2 ring-[var(--accent)]" : ""}`}>
            <b className="block">{x.n}. {x.t}</b>
            <span className={`block text-xs ${x.warn ? "text-amber-600" : "text-[var(--muted)]"}`}>{x.d}</span>
          </Link></li>
        ))}
      </ol>

      {<div className={step > 1 ? "md:sticky md:top-2 z-10 rounded-2xl bg-[var(--bg,var(--surface))]" : ""}><ZonesOverviewMap compact={step > 1}
        zones={cards.map((c) => ({ id: c.z.id, name: c.z.name, color: c.z.color, polygon: c.z.polygon, label: label(c.z.name, c.z.pickup_day || c.days[0] || null, c.n) + (step === 3 ? ` · ${crew.filter((u) => c.crewIds.includes(u.id)).map((u) => u.name.split(" ")[0]).join(", ") || "nobody"}` : ""), title: c.z.name, day: c.z.pickup_day || c.days[0] || null, lines: c.z.lines }))}
        pins={[
          // Step 2: every house as a dot in its zone's color (tap to pick it for a move); red = needs a zone.
          ...(step === 2 ? clients.filter((c) => c.zone_id != null && c.lat != null).map((c) => { const z = cards.find((k) => k.z.id === c.zone_id)?.z; const k = cards.find((x) => x.z.id === c.zone_id); return { id: c.id, lat: c.lat!, lng: c.lng!, color: z?.color || "#6b7280", title: `${c.address.split(",")[0]} · ${z?.name || ""} · tap to move`, day: z?.pickup_day || c.garbage_day, info: `${c.address.split(",")[0]}\n${c.name} · city pickup ${c.garbage_day || "unknown"}\nZone: ${z?.name || ""}\n${z?.pickup_day || "Any day"} · ${k?.n ?? 0}/${cap}` }; }) : []),
          ...needs.filter((c) => c.lat != null).map((c) => ({ ...(step === 2 ? { id: c.id, info: `${c.address.split(",")[0]}\n${c.name} · city pickup ${c.garbage_day || "unknown"}\nNeeds a zone` } : {}), lat: c.lat!, lng: c.lng!, color: "#dc2626", title: `${c.address} · needs a zone`, day: c.garbage_day })),
        ]}
      /></div>}

      {step === 1 && <div id="step1"><ZoneTestPanel real orTools={orTools} minSize={minSize} cap={cap} maxMiles={maxMiles} testCount={counts.test} demoCount={counts.demo} unzonedReal={needs.filter((c) => c.lat != null).length} streets={[]} /></div>}

      {step === 2 && needs.length === 0 && <p className="card muted">Everyone has a zone. Nothing to place.</p>}
      {step === 2 && cards.length > 0 && (
        <MoveHouses cap={cap} minSize={minSize}
          zones={cards.map((c) => ({ id: c.z.id, name: c.z.name, color: c.z.color, day: c.z.pickup_day || c.days[0] || null, n: c.n, center: centers.get(c.z.id) || null }))}
          houses={clients.map((c) => ({ id: c.id, name: c.name, address: c.address, lat: c.lat, lng: c.lng, garbage_day: c.garbage_day, zone_id: c.zone_id }))} />
      )}
      {step === 2 && needs.length > 0 && (
        <section id="needs" className="card space-y-3 border-red-300">
          <div>
            <h2 className="h2 flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-red-500" />{needs.length} need a zone</h2>
            <p className="text-sm text-[var(--muted)]">Red pins on the map. Run zoning couldn&apos;t fit these (leftover, wrong day, too far). Pick a nearby zone: same pickup day first, closest first, with how full it is. Full zones are fine: you can go past {cap} by hand. A zone on another day asks first, then the house runs on that zone&apos;s day. They aren&apos;t on any crew run until you place them.</p>
          </div>
          <ul className="divide-y divide-[var(--border)]">
            {needs.slice(0, 60).map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <Link href={`/owner/customers/${c.id}`} className="min-w-0"><span className="block font-medium truncate">{c.address}</span><span className="block text-xs text-[var(--muted)]">{c.name} · {c.garbage_day || "no pickup day"}</span></Link>
                <PlaceCustomer clientId={c.id} house={c.lat != null ? [c.lat, c.lng!] : null} options={optionsFor(c)} />
              </li>
            ))}
          </ul>
          {needs.length > 60 && <p className="text-xs text-[var(--muted)]">Showing 60 of {needs.length}.</p>}
        </section>
      )}

      {step === 3 && cards.length > 0 && (
        <div id="step3">
          <p className="text-sm text-[var(--muted)]">Tap names on each zone to choose who works it. That zone then shows on their Today page. Pay: ${runPay} per run.</p>
        </div>
      )}
      {step === 3 && <div className="grid gap-3 md:grid-cols-2">
        {cards.map((c) => {
          const pct = Math.min(100, (c.n / cap) * 100);
          const tone = c.n >= cap ? "bg-red-500" : c.n >= cap - 2 ? "bg-amber-500" : "bg-[var(--accent)]";
          const heavy = cards.length > 1 && median > 0 && c.n >= median * 1.5 && c.n - median >= 4;
          return (
            <HoverZone key={c.z.id} id={c.z.id} className="card space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="font-semibold flex items-center gap-2"><span className="h-3 w-3 rounded-full shrink-0" style={{ background: c.z.color }} />{c.z.name}</h2>
                  <div className="mt-1"><ZoneDay zoneId={c.z.id} value={c.z.pickup_day} /></div>
                </div>
                <div className="text-right">
                  <div className={`text-2xl font-bold num ${c.n > cap ? "text-red-600" : ""}`}>{c.n} <span className="text-base text-[var(--muted)] font-medium">/ {cap}</span></div>
                  {c.n < minSize && <span className="pill bg-red-100 text-red-700 text-[11px]">Under {minSize}</span>}
                  {c.n > cap ? <span className="pill bg-red-100 text-red-700 text-[11px]">Over by {c.n - cap}</span> : c.n === cap && <span className="pill bg-red-100 text-red-700 text-[11px]">Full</span>}
                </div>
              </div>
              <ZoneMiniMap name={c.z.name} color={c.z.color} lines={c.z.lines} polygon={c.z.polygon} houses={c.mine.filter((m) => m.lat != null).map((m) => [m.lat!, m.lng!] as LatLng)} />
              <div className="h-2.5 overflow-hidden rounded-full bg-[var(--border)]"><span className={`block h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} /></div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="stat-tile px-2 py-1.5"><div className="font-bold num">{c.cans}</div><div className="text-[0.7rem] text-[var(--muted)]">cans</div></div>
                <div className="stat-tile px-2 py-1.5"><div className="font-bold num">~{c.mins} min</div><div className="text-[0.7rem] text-[var(--muted)]">per run{c.measured ? "" : " (est.)"}</div></div>
                <div className="stat-tile px-2 py-1.5"><div className={`font-bold num ${c.span > maxMiles ? "text-red-600" : ""}`}>{c.span.toFixed(2)} / {maxMiles}</div><div className="text-[0.7rem] text-[var(--muted)]">mi across</div></div>
              </div>
              {heavy && <p className="flex items-center gap-1.5 text-xs font-medium text-amber-700"><Icon name="flag" size={13} />Much heavier than your other zones ({c.n} vs about {median}). Think about splitting it.</p>}
              {c.days.length > 1 && (c.z.pickup_day
                ? <p className="text-xs font-medium text-amber-600">{c.mine.filter((m) => m.garbage_day && m.garbage_day !== c.z.pickup_day).map((m) => `${m.address.split(",")[0]} (city pickup ${m.garbage_day!.slice(0, 3)})`).join(", ")}: {c.mine.filter((m) => m.garbage_day && m.garbage_day !== c.z.pickup_day).length === 1 ? "runs" : "run"} {c.z.pickup_day.slice(0, 3)} with this zone.</p>
                : <p className="text-xs font-medium text-red-600">Mixed pickup days here ({c.days.join(", ")}). Set the zone&apos;s day so they all run together.</p>)}
              <div><div className="text-xs font-semibold text-[var(--muted)] mb-1 flex items-center gap-2">Crew{c.crewIds.length === 0 && <span className="pill bg-amber-100 text-amber-800 text-[11px]">Nobody assigned</span>}</div><ZoneCrew zoneId={c.z.id} crew={crew} assigned={c.crewIds} /></div>
              <p className="text-xs text-[var(--muted)]">Crew pay: <b className="text-[var(--text)]">${runPay}</b> per run (curb run and back-up run each). Change it in Settings.</p>
              <div className="flex items-center gap-4 text-sm">
                <Link href={`/owner/crew/routes?zone=${c.z.id}`} className="font-semibold text-[var(--accent-text)]">Stop order</Link>
                <SplitZone zone={lite.find((l) => l.id === c.z.id)!} houses={c.mine.map((m) => ({ id: m.id, address: m.address, name: m.name, garbage_day: m.garbage_day }))} />
              </div>
            </HoverZone>
          );
        })}
      </div>}
      {step === 3 && cards.length === 0 && <p className="card muted">No zones yet. Tap Draw or edit outlines to draw your first one.</p>}
      {step === 3 && cards.length > 1 && <MergeZones zones={lite} cap={cap} />}

      {step === 1 && !process.env.VERCEL && <details className="card">
        <summary className="cursor-pointer font-semibold">Practice with test data</summary>
        <div className="mt-3"><ZoneTestPanel orTools={orTools} minSize={minSize} cap={cap} maxMiles={maxMiles} testCount={counts.test} demoCount={counts.demo} unzonedReal={unzonedReal} streets={houseCounts(await knockStreetNames())} /></div>
      </details>}

      <div className="flex justify-between gap-2">
        {step > 1 ? <Link href={["", "/owner/zones/run", "/owner/zones/stragglers"][step - 1]} className="btn-secondary py-2"><Icon name="arrowLeft" size={15} />Back</Link> : <span />}
        {step < 3 && <Link href={["", "/owner/zones/stragglers", "/owner/zones/crew"][step]} className="btn-primary py-2">Next: {step === 1 ? "Stragglers" : "Assign crew"}</Link>}
      </div>
    </div>
  );
}
