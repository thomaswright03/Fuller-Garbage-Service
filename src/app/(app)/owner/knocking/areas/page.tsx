import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import ZoneMiniMap from "@/components/ZoneMiniMap";
import { TurfKnockers } from "@/components/ZoneTools";

export const dynamic = "force-dynamic";

type LL = [number, number];

/** Door knocking: give each knocking area (drawn on the Pins map) to door knockers. */
export default async function AssignArea() {
  await requireOwner();
  const sql = await db();
  const turfs = await sql<{ id: number; name: string; color: string; polygon: LL[] }[]>`select id, name, color, polygon from turfs order by name`;
  const links = await sql<{ turf_id: number; user_id: number }[]>`select turf_id, user_id from knocker_turfs`;
  const knockers = await sql<{ id: number; name: string; role: string }[]>`select id, name, role from users where active and role in ('knocker', 'owner') order by role desc, name`;
  // Houses already knocked inside each area's box, for the preview dots.
  const leads = await sql<{ lat: number; lng: number }[]>`select lat, lng from leads where lat is not null limit 5000`;
  const inside = (poly: LL[], [y, x]: LL) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [yi, xi] = poly[i], [yj, xj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const empty = turfs.filter((t) => !links.some((l) => l.turf_id === t.id)).length;
  const idle = knockers.filter((k) => k.role === "knocker" && !links.some((l) => l.user_id === k.id));
  const warn = "grid h-6 w-6 shrink-0 place-items-center rounded-full bg-amber-400 text-sm font-black text-amber-950";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="h1">Assign an area</h1><p className="muted">Give each knocking area to door knockers. They see it outlined on their Knock map, so two people don&apos;t hit the same street.</p></div>
        <Link href="/owner/knocking?draw=1" className="btn-primary py-2">Draw a new area</Link>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div className="stat-tile px-3 py-2.5"><div className="text-2xl font-bold num">{turfs.length}</div><div className="text-xs text-[var(--muted)]">areas</div></div>
        <div className={`stat-tile relative px-3 py-2.5 ${empty ? "ring-2 ring-amber-400/70" : ""}`}><div className={`text-2xl font-bold num ${empty ? "text-amber-600" : ""}`}>{empty}</div><div className="text-xs text-[var(--muted)]">areas with nobody</div>{empty > 0 && <span className={`${warn} absolute right-2 top-2`}>!</span>}</div>
        <div className={`stat-tile relative px-3 py-2.5 ${idle.length ? "ring-2 ring-amber-400/70" : ""}`}><div className={`text-2xl font-bold num ${idle.length ? "text-amber-600" : ""}`}>{idle.length}</div><div className="text-xs text-[var(--muted)]">knockers with no area</div>{idle.length > 0 && <span className={`${warn} absolute right-2 top-2`}>!</span>}</div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem] lg:items-start">
        <section className="grid gap-3 md:grid-cols-2">
          {turfs.length === 0 && <p className="card muted md:col-span-2">No knocking areas yet. Tap Draw a new area.</p>}
          {turfs.map((t) => {
            const who = links.filter((l) => l.turf_id === t.id).map((l) => l.user_id);
            const poly = Array.isArray(t.polygon) ? t.polygon : [];
            const doors = poly.length > 2 ? leads.filter((l) => inside(poly, [l.lat, l.lng])) : [];
            return (
              <div key={t.id} className={`card space-y-3 ${who.length ? "" : "ring-2 ring-amber-400/70"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-2 font-semibold"><span className="h-3 w-3 shrink-0 rounded-full" style={{ background: t.color }} /><span className="truncate">{t.name}</span></h2>
                    <p className="mt-0.5 text-xs text-[var(--muted)]">{doors.length} doors knocked inside</p>
                  </div>
                  {!who.length && <span className={warn} title="Nobody assigned" aria-label="Nobody assigned">!</span>}
                </div>
                <ZoneMiniMap name={t.name} color={t.color} lines={null} polygon={poly.length > 2 ? poly : null} houses={doors.map((d) => [d.lat, d.lng] as LL)} />
                <div>
                  <div className="mb-1 text-xs font-semibold text-[var(--muted)]">Door knockers {!who.length && <span className="pill ml-1 bg-amber-100 text-[11px] text-amber-800">Nobody assigned</span>}</div>
                  <TurfKnockers turfId={t.id} knockers={knockers} assigned={who} />
                </div>
              </div>
            );
          })}
        </section>

        <section className="card space-y-2">
          <h2 className="h2">Door knockers</h2>
          <ul className="divide-y divide-[var(--border)]">
            {knockers.map((k) => {
              const mine = turfs.filter((t) => links.some((l) => l.turf_id === t.id && l.user_id === k.id));
              const flag = k.role === "knocker" && !mine.length;
              return (
                <li key={k.id} className="flex items-center gap-3 py-2">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--surface-2,rgba(0,0,0,.05))] text-sm font-bold">{k.name.charAt(0)}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{k.name}{k.role === "owner" && <span className="font-normal text-[var(--muted)]"> · owner</span>}</div>
                    <div className="flex flex-wrap gap-1 text-xs text-[var(--muted)]">{mine.length ? mine.map((t) => <span key={t.id} className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: t.color }} />{t.name}</span>) : "No area"}</div>
                  </div>
                  {flag && <span className={warn} title="No area" aria-label="No area">!</span>}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
