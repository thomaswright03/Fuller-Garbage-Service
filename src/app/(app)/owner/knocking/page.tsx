import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { LEAD_STATUS, TZ, addDays, todayISO } from "@/lib/util";
import PinsMap from "@/components/PinsMap";
import { knockStreets } from "@/lib/knockStreets";
import Link from "next/link";
import ZoneMap from "@/components/ZoneMap";

export const dynamic = "force-dynamic";

const RANGES = [["1", "Today"], ["7", "7 days"], ["30", "30 days"], ["all", "All time"]] as const;

/** All knockers' pins on one map, with filters. */
export default async function KnockingMap({ searchParams }: { searchParams: Promise<{ who?: string; status?: string; days?: string; draw?: string }> }) {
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
  if (sp.draw) {
    // Knocking zones: draw an area, name it, pick the door knocker. They see it outlined on their Knock map.
    const turfs = await sql`
      select t.id, t.name, t.color, 0 as flat_rate, t.polygon, 0 as clients,
        coalesce((select array_agg(user_id) from knocker_turfs where turf_id = t.id), '{}') as employees
      from turfs t order by t.name`;
    const clients = await sql`select c.id, c.name, c.address, c.lat, c.lng, '#111827' as zone_color from clients c where c.lat is not null and c.status <> 'cancelled'`;
    const knockers = await sql`select id, name from users where active and role in ('knocker', 'owner') order by role desc, name`;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h1 className="h1">Knocking zones</h1><p className="muted">Draw an area, name it and pick the door knocker. They see it outlined on their Knock map, so two people don&apos;t hit the same street. Yellow streets are the knock streets.</p></div>
          <Link href="/owner/knocking" className="btn-secondary py-2">Back to pins</Link>
        </div>
        <ZoneMap mode="turf" zones={turfs as never} clients={clients as never} leads={pins.map((p) => ({ ...p, name: "" })) as never} employees={knockers as never} streets={await knockStreets()} />
      </div>
    );
  }
  const turfs = await sql<{ id: number; name: string; color: string; polygon: [number, number][] }[]>`
    select t.id, t.name || coalesce(' · ' || (select string_agg(split_part(u.name, ' ', 1), ', ') from knocker_turfs k join users u on u.id = k.user_id where k.turf_id = t.id), ' · nobody') as name, t.color, t.polygon
    from turfs t`;
  const counts = Object.fromEntries(Object.keys(LEAD_STATUS).map((k) => [k, pins.filter((p) => p.status === k).length]));
  const sel = "input py-2 text-sm w-auto";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="h1">Door knocking map</h1><p className="muted">Every door your knockers have marked. Tap a pin for who and when. Outlined areas are knocking zones.</p></div>
        <Link href="/owner/knocking?draw=1" className="btn-primary py-2">Draw knocking zone</Link>
      </div>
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
