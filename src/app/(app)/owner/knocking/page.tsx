import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { LEAD_STATUS, TZ, addDays, todayISO } from "@/lib/util";
import PinsMap from "@/components/PinsMap";
import AutoForm from "@/components/AutoForm";
import { knockStreets } from "@/lib/knockStreets";
import { redirect } from "next/navigation";

export const metadata = { title: "Pins map" };
export const dynamic = "force-dynamic";

/** Ring colors for door knockers. None of them is a result color (red, orange, green, light blue, gray, black). */
const KNOCKER_RINGS = ["#9333ea", "#db2777", "#0d9488", "#4f46e5", "#92400e", "#65a30d", "#be185d", "#1e3a8a", "#a16207", "#7c3aed"];
const RANGES = [["all", "All time"], ["1", "Today"], ["7", "Last 7 days"], ["30", "Last 30 days"]] as const;
const LIMIT = 5000;

/** All knockers' pins on one map, with filters. */
export default async function KnockingMap({ searchParams }: { searchParams: Promise<{ who?: string; status?: string; days?: string; draw?: string }> }) {
  await requireOwner();
  const sp = await searchParams;
  const sql = await db();
  const days = RANGES.some(([v]) => v === sp.days) ? sp.days! : "all";
  const from = days === "all" ? "2000-01-01" : addDays(todayISO(), -(Number(days) - 1));
  const knockers = await sql<{ id: number; name: string }[]>`select distinct u.id, u.name from users u join leads l on l.knocked_by = u.id order by u.name`;
  // Each door knocker keeps one ring color (by the order they joined), whatever the filters show.
  const ringOf = new Map([...knockers].sort((a, b) => a.id - b.id).map((k, i) => [k.id, KNOCKER_RINGS[i % KNOCKER_RINGS.length]]));
  const pins = await sql<{ id: number; lat: number; lng: number; status: string; address: string; who: string | null; at: string; client_id: number | null; knocked_by: number | null; name: string | null; notes: string | null; total: number }[]>`
    select l.id, l.lat, l.lng, l.status, l.address, l.client_id, l.knocked_by, l.name, l.notes, u.name as who,
      to_char(l.created_at at time zone ${TZ}, 'Mon FMDD, YYYY · FMHH12:MI AM') as at, count(*) over ()::int as total
    from leads l left join users u on u.id = l.knocked_by
    where l.lat is not null and (
      -- "Do not knock" doors are on the map no matter what the filters say.
      l.status = 'no_knock' or (
        (l.created_at at time zone ${TZ})::date >= ${from}
        and (${sp.who || ""} = '' or l.knocked_by::text = ${sp.who || ""})
        and (${sp.status || ""} = '' or l.status = ${sp.status || ""})))
    order by (l.status = 'no_knock') desc, l.created_at desc limit ${LIMIT}`;
  const total = pins[0]?.total ?? 0;
  const filtered = !!sp.who || !!sp.status || days !== "all";
  if (sp.draw) redirect("/owner/knocking/areas");
  // Answer rate and close rate for the chosen knocker and dates (every result, whatever the result filter says).
  const [st] = await sql<{ doors: number; answered: number; signups: number }[]>`
    select count(*)::int as doors, count(*) filter (where l.status not in ('not_home', 'no_knock'))::int as answered, count(*) filter (where l.status = 'client')::int as signups
    from leads l where (l.created_at at time zone ${TZ})::date >= ${from} and (${sp.who || ""} = '' or l.knocked_by::text = ${sp.who || ""})`;
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
  const whoName = knockers.find((k) => String(k.id) === sp.who)?.name;
  const rangeLabel = days === "1" ? "today" : days === "all" ? "all time" : `last ${days} days`;
  const turfs = await sql<{ id: number; name: string; color: string; polygon: [number, number][] }[]>`
    select t.id, t.name || coalesce(' · ' || (select string_agg(split_part(u.name, ' ', 1), ', ') from knocker_turfs k join users u on u.id = k.user_id where k.turf_id = t.id), ' · nobody') as name, t.color, t.polygon
    from turfs t`;
  const counts = Object.fromEntries(Object.keys(LEAD_STATUS).map((k) => [k, pins.filter((p) => p.status === k).length]));
  const sel = "input py-2 text-sm w-auto";
  return (
    <div className="space-y-3">
      <div><h1 className="h1">Pins map</h1><p className="muted">Every door your door knockers have marked, company-wide. Tap a pin for who and when. The ring around a pin is who placed it. Outlined shapes are knocking areas.</p></div>
      <AutoForm className="card p-3 flex flex-wrap items-center gap-2">
        <select name="who" defaultValue={sp.who || ""} className={sel} aria-label="Knocker"><option value="">All knockers</option>{knockers.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
        <select name="status" defaultValue={sp.status || ""} className={sel} aria-label="Result"><option value="">Every result</option>{Object.entries(LEAD_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
        <select name="days" defaultValue={days} className={sel} aria-label="When">{RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <span className="ml-auto text-sm text-[var(--muted)]">{pins.length} {pins.length === 1 ? "pin" : "pins"}</span>
      </AutoForm>
      {total > LIMIT && <p className="rounded-xl bg-amber-100 px-3 py-2 text-sm font-medium text-amber-900">Showing the newest {LIMIT.toLocaleString()} of {total.toLocaleString()} pins. Pick a knocker or a shorter date range to see the rest.</p>}
      <div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {[
            { n: st.doors, t: "doors knocked" },
            { n: st.answered, t: "answered" },
            { n: pct(st.answered, st.doors), t: "answer rate", tip: "Answered ÷ doors knocked. Not home and Do not knock count as no answer." },
            { n: st.signups, t: st.signups === 1 ? "new customer" : "new customers" },
            { n: pct(st.signups, st.answered), t: "close rate", tip: "New customers ÷ doors that answered." },
          ].map((x) => <div key={x.t} title={x.tip} className="stat-tile px-3 py-2.5"><div className="text-2xl font-bold num">{x.n}</div><div className="text-xs text-[var(--muted)]">{x.t}</div></div>)}
        </div>
        <p className="mt-1.5 text-xs text-[var(--muted)]">{whoName ? `${whoName} only` : "Whole company"}, {rangeLabel}. Pick a knocker or a date range above to narrow it, and the map and these numbers change right away. Answer rate is answered ÷ knocked; close rate is new customers ÷ answered.</p>
      </div>
      <PinsMap pins={pins.map((p) => ({ ...p, ring: p.knocked_by ? ringOf.get(p.knocked_by) ?? null : null }))} turfs={turfs} streets={await knockStreets()} />
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[var(--text-2)]">
        {Object.entries(LEAD_STATUS).map(([k, v]) => <span key={k} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border border-white/60" style={{ background: v.color }} />{v.label} <span className="text-[var(--muted)] num">{counts[k]}</span></span>)}
        {filtered && counts.no_knock > 0 && <span className="text-[var(--muted)]">· Do not knock doors always show, whatever the filter.</span>}
      </div>
      {knockers.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-2)]">
          <span className="font-semibold text-[var(--muted)]">Ring = who placed it</span>
          {knockers.map((k) => <span key={k.id} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border-[3px] bg-[var(--surface)]" style={{ borderColor: ringOf.get(k.id) }} />{k.name} <span className="text-[var(--muted)] num">{pins.filter((p) => p.knocked_by === k.id).length}</span></span>)}
        </div>
      )}
    </div>
  );
}
