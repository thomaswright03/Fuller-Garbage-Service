import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { LEAD_STATUS, TZ, addDays, todayISO } from "@/lib/util";
import PinsMap from "@/components/PinsMap";
import { knockStreets } from "@/lib/knockStreets";

export const dynamic = "force-dynamic";

const RANGES = [["1", "Today"], ["7", "7 days"], ["30", "30 days"], ["all", "All time"]] as const;

/** All knockers' pins on one map, with filters. */
export default async function KnockingMap({ searchParams }: { searchParams: Promise<{ who?: string; status?: string; days?: string }> }) {
  await requireOwner();
  const sp = await searchParams;
  const sql = await db();
  const days = RANGES.some(([v]) => v === sp.days) ? sp.days! : "30";
  const from = days === "all" ? "2000-01-01" : addDays(todayISO(), -(Number(days) - 1));
  const knockers = await sql<{ id: number; name: string }[]>`select distinct u.id, u.name from users u join leads l on l.knocked_by = u.id order by u.name`;
  const pins = await sql<{ id: number; lat: number; lng: number; status: string; address: string; who: string | null; at: string }[]>`
    select l.id, l.lat, l.lng, l.status, l.address, u.name as who, to_char(l.created_at at time zone ${TZ}, 'Mon DD') as at
    from leads l left join users u on u.id = l.knocked_by
    where l.lat is not null and (l.created_at at time zone ${TZ})::date >= ${from}
      and (${sp.who || ""} = '' or l.knocked_by::text = ${sp.who || ""})
      and (${sp.status || ""} = '' or l.status = ${sp.status || ""})
    order by l.created_at desc limit 5000`;
  const turfs = await sql<{ id: number; name: string; color: string; polygon: [number, number][] }[]>`select id, name, color, polygon from turfs`;
  const counts = Object.fromEntries(Object.keys(LEAD_STATUS).map((k) => [k, pins.filter((p) => p.status === k).length]));
  const sel = "input py-2 text-sm w-auto";
  return (
    <div className="space-y-3">
      <div><h1 className="h1">Door knocking map</h1><p className="muted">Every door your knockers have marked. Tap a pin for who and when.</p></div>
      <form className="card p-3 flex flex-wrap items-center gap-2">
        <select name="who" defaultValue={sp.who || ""} className={sel} aria-label="Knocker"><option value="">All knockers</option>{knockers.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
        <select name="status" defaultValue={sp.status || ""} className={sel} aria-label="Result"><option value="">Every result</option>{Object.entries(LEAD_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
        <select name="days" defaultValue={days} className={sel} aria-label="When">{RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <button className="btn-secondary py-2 text-sm">Show</button>
        <span className="ml-auto text-sm text-[var(--muted)]">{pins.length} doors</span>
      </form>
      <PinsMap pins={pins} turfs={turfs} streets={await knockStreets()} />
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[var(--text-2)]">
        {Object.entries(LEAD_STATUS).map(([k, v]) => <span key={k} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border border-white/60" style={{ background: v.color }} />{v.label} <span className="text-[var(--muted)] num">{counts[k]}</span></span>)}
      </div>
    </div>
  );
}
