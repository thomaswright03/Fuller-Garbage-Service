import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { stopsFor, type Stop } from "@/lib/stops";
import { DAYS, addDays, colorName, prettyDate, startOfWeek, todayISO, TZ } from "@/lib/util";
import AutoRefresh from "@/components/AutoRefresh";
import { stragglerCount } from "@/lib/zones";

export const dynamic = "force-dynamic";

type Run = { key: string; zoneId: number | null; zone: string; color: string; kind: "out" | "in"; stops: Stop[] };

const time = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ }) : null);

/** Can crew status: today's back-up runs and tonight's curb runs, zone by zone, live. */
export default async function CrewStatus() {
  const me = await requireOwner();
  const sql = await db();
  const today = todayISO();
  const [inStops, outStops] = await Promise.all([stopsFor(today, "in", me), stopsFor(today, "out", me)]);
  const problems = await sql<{ id: number; address: string; note: string | null; who: string | null; kind: string; at: string }[]>`
    select p.id, c.address, p.note, u.name as who, p.kind, p.created_at as at from problem_reports p join clients c on c.id = p.client_id left join users u on u.id = p.user_id
    where p.service_date = ${today} or (p.status = 'open' and p.created_at > now() - interval '2 days') order by p.created_at desc limit 20`;

  // Every saved zone, and every can crew member with their zones.
  const zones = await sql<{ id: number; name: string; color: string; pickup_day: string | null; n: number }[]>`
    select z.id, z.name, z.color, z.pickup_day, (select count(*)::int from clients c where c.zone_id = z.id and c.status = 'active') as n
    from zones z order by z.pickup_day nulls last, z.name`;
  const crewAll = await sql<{ id: number; name: string; pay_type: string }[]>`select id, name, pay_type from users where active and role = 'employee' order by name`;
  const links = await sql<{ zone_id: number; user_id: number }[]>`select zone_id, user_id from employee_zones`;
  const week0 = startOfWeek(today), week = Array.from({ length: 7 }, (_, i) => addDays(week0, i));
  const doneWeek = await sql<{ user_id: number; n: number }[]>`select user_id, count(*)::int as n from services where status = 'done' and service_date between ${week0} and ${week[6]} and user_id is not null group by user_id`;
  const dayOf = (iso: string) => DAYS[new Date(iso + "T12:00:00Z").getUTCDay()];

  const runs: Run[] = [];
  for (const [kind, list] of [["in", inStops], ["out", outStops]] as const) {
    const byZone = new Map<string, Stop[]>();
    for (const s of list) byZone.set(String(s.zone_id ?? "none"), [...(byZone.get(String(s.zone_id ?? "none")) || []), s]);
    for (const [k, stops] of byZone) {
      const s0 = stops[0];
      runs.push({ key: `${kind}-${k}`, zoneId: s0.zone_id ?? null, zone: s0.zone_name ? `(${colorName(s0.zone_color)}) ${s0.zone_name}` : "No zone", color: s0.zone_color || "#dc2626", kind, stops });
    }
  }
  const count = (r: Run, st: string) => r.stops.filter((s) => s.status === st).length;
  const state = (r: Run) => (count(r, "todo") === 0 ? "Done" : count(r, "done") + count(r, "skipped") > 0 ? "In progress" : "Not started");
  const all = [...inStops, ...outStops];
  const workers = new Set(all.filter((s) => s.status !== "todo" && s.worker).map((s) => s.worker));
  const stragglers = await stragglerCount();
  const unstaffed = zones.filter((z) => !links.some((l) => l.zone_id === z.id && crewAll.some((u) => u.id === l.user_id))).length;
  const summary = [
    { n: `${runs.filter((r) => state(r) === "Done").length}/${runs.length}`, t: "runs done" },
    { n: `${all.filter((s) => s.status === "done").length}/${all.length}`, t: "stops done" },
    { n: all.filter((s) => s.status === "skipped").length, t: "skipped", warn: all.some((s) => s.status === "skipped") },
    { n: workers.size, t: "crew working" },
  ];
  const tone: Record<string, string> = { Done: "bg-[color-mix(in_srgb,var(--accent)_18%,var(--surface))] text-[var(--accent-text)]", "In progress": "bg-amber-100 text-amber-800", "Not started": "bg-[var(--surface-2,rgba(0,0,0,.05))] text-[var(--muted)]" };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><h1 className="h1">Can crew status</h1><p className="muted">{prettyDate(today)}: who&apos;s out, how far along each zone is, and anything skipped.</p></div>
        <AutoRefresh seconds={30} />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {summary.map((x) => <div key={x.t} className="stat-tile px-3 py-2.5"><div className={`text-2xl font-bold num ${x.warn ? "text-amber-600" : ""}`}>{x.n}</div><div className="text-xs text-[var(--muted)]">{x.t}</div></div>)}
        {[{ n: stragglers, t: stragglers === 1 ? "straggler (no zone)" : "stragglers (no zone)", href: "/owner/zones/stragglers", tip: "Houses with no zone: put them in one on Stragglers & moves" },
          { n: unstaffed, t: unstaffed === 1 ? "zone with no crew" : "zones with no crew", href: "/owner/zones/crew", tip: "Give these zones a can crew member on Assign crew" }].map((x) => (
          <Link key={x.t} href={x.href} title={x.n ? x.tip : undefined} className={`stat-tile relative px-3 py-2.5 ${x.n ? "ring-2 ring-amber-400/70" : ""}`}>
            <div className={`text-2xl font-bold num ${x.n ? "text-amber-600" : ""}`}>{x.n}</div><div className="text-xs text-[var(--muted)]">{x.t}</div>
            {x.n > 0 && <span aria-label="Needs attention" className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-amber-400 text-sm font-black text-amber-950">!</span>}
          </Link>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <section className="space-y-3">
          <div><h2 className="h2">Zones · {zones.length}</h2><p className="text-sm text-[var(--muted)]">Every zone, with today&apos;s back-up run and tonight&apos;s curb run if it has one.</p></div>
          {zones.length === 0 && <p className="card muted">No zones yet.</p>}
          {zones.map((z) => {
            const crew = crewAll.filter((u) => links.some((l) => l.zone_id === z.id && l.user_id === u.id)).map((u) => u.name.split(" ")[0]);
            const zr = runs.filter((r) => r.zoneId === z.id);
            return (
              <div key={z.id} className={`card space-y-2.5 ${crew.length ? "" : "ring-2 ring-amber-400/70"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="flex items-center gap-2 font-semibold"><span className="h-3 w-3 shrink-0 rounded-full" style={{ background: z.color }} /><span className="truncate">({colorName(z.color)}) {z.name}</span></h3>
                    <p className="mt-0.5 text-xs text-[var(--muted)]">{z.pickup_day || "No day set"} · {z.n} houses · {crew.length ? crew.join(", ") : <span className="font-semibold text-amber-600">nobody assigned</span>}</p>
                  </div>
                  {!crew.length && <Link href="/owner/zones/crew" title="Nobody assigned" aria-label="Nobody assigned" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-amber-400 text-base font-black text-amber-950">!</Link>}
                </div>
                {zr.length === 0 && <p className="text-xs text-[var(--muted)]">No run today or tonight.</p>}
                {zr.map((r) => {
                  const done = count(r, "done"), skipped = count(r, "skipped"), total = r.stops.length, st = state(r);
                  const last = r.stops.filter((x) => x.done_at).map((x) => new Date(x.done_at as unknown as string)).sort((a, b) => +b - +a)[0];
                  const who = [...new Set(r.stops.filter((x) => x.status !== "todo" && x.worker).map((x) => x.worker!.split(" ")[0]))];
                  return (
                    <div key={r.key} className="space-y-1.5 rounded-xl bg-[var(--surface-2,rgba(0,0,0,.04))] p-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs"><b>{r.kind === "in" ? "Back-up run (today)" : "Curb run (tonight)"}</b><span className={`pill text-[11px] font-semibold ${tone[st]}`}>{st}</span></div>
                      <div className="flex h-2 overflow-hidden rounded-full bg-[var(--border)]">
                        <span className="h-full bg-[var(--accent)]" style={{ width: `${(done / total) * 100}%` }} />
                        <span className="h-full bg-amber-500" style={{ width: `${(skipped / total) * 100}%` }} />
                      </div>
                      <div className="flex flex-wrap gap-x-3 text-xs text-[var(--muted)]"><span><b className="text-[var(--text)] num">{done}</b> done</span><span><b className="text-[var(--text)] num">{skipped}</b> skipped</span><span><b className="text-[var(--text)] num">{total - done - skipped}</b> left</span>{who.length > 0 && <span>· {who.join(", ")}</span>}<span className="ml-auto">{last ? `Last ${time(last)}` : ""}</span></div>
                      {skipped > 0 && <ul className="text-xs">{r.stops.filter((x) => x.status === "skipped").map((x) => <li key={x.id}><b>{x.address.split(",")[0]}</b> · {x.skip_reason || "no reason"}</li>)}</ul>}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </section>

        <section className="space-y-3">
          <div><h2 className="h2">Can crew · {crewAll.length}</h2><p className="text-sm text-[var(--muted)]">This week ({prettyDate(week[0])} – {prettyDate(week[6])}): each person&apos;s runs, day by day.</p></div>
          {crewAll.map((u) => {
            const mine = zones.filter((z) => links.some((l) => l.zone_id === z.id && l.user_id === u.id));
            // A zone picked up on day D: curb run the evening before, back-up run that day.
            const jobs = week.flatMap((d) => [
              ...mine.filter((z) => z.pickup_day === dayOf(addDays(d, 1))).map((z) => ({ d, z, kind: "Curb run" })),
              ...mine.filter((z) => z.pickup_day === dayOf(d)).map((z) => ({ d, z, kind: "Back-up run" })),
            ]);
            const stops = jobs.reduce((a, j) => a + j.z.n, 0);
            const done = doneWeek.find((x) => x.user_id === u.id)?.n || 0;
            return (
              <div key={u.id} className="card space-y-2.5">
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--surface-2,rgba(0,0,0,.05))] text-sm font-bold">{u.name.charAt(0)}</span>
                  <div className="min-w-0 flex-1"><div className="truncate font-semibold">{u.name}</div><div className="text-xs text-[var(--muted)]">{mine.length ? `${mine.length} ${mine.length === 1 ? "zone" : "zones"} · ${jobs.length} runs · ${stops} stops this week` : "No zones"}</div></div>
                  <div className="text-right"><div className="font-bold num">{done}</div><div className="text-[11px] text-[var(--muted)]">done this week</div></div>
                </div>
                {jobs.length === 0 ? <p className="rounded-xl bg-[var(--surface-2,rgba(0,0,0,.04))] px-3 py-2 text-xs text-[var(--muted)]">Unassigned this week. Give them a zone on Zones · Assign crew.</p> : (
                  <ul className="space-y-1">
                    {week.filter((d) => jobs.some((j) => j.d === d)).map((d) => (
                      <li key={d} className={`flex gap-3 rounded-xl px-2.5 py-1.5 text-xs ${d === today ? "bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))]" : ""}`}>
                        <span className="w-10 shrink-0 font-semibold">{dayOf(d).slice(0, 3)}{d === today ? "·" : ""}</span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          {jobs.filter((j) => j.d === d).map((j) => <span key={j.kind + j.z.id} className="flex items-center gap-1.5 truncate"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: j.z.color }} />{j.kind} · ({colorName(j.z.color)}) {j.z.name} · {j.z.n} stops</span>)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </section>
      </div>

      <section className="space-y-2">
        <h2 className="h2">Problems reported</h2>
        {problems.length === 0 ? <p className="card muted">Nothing reported today.</p> : (
          <ul className="card divide-y divide-[var(--border)] py-1">
            {problems.map((p) => <li key={p.id} className="py-2 text-sm"><b>{p.address.split(",")[0]}</b> <span className="text-[var(--muted)]">· {p.kind === "in" ? "back-up" : "curb"} run · {p.who || "crew"} · {time(p.at)}</span>{p.note && <div className="text-[var(--text-2)]">{p.note}</div>}</li>)}
          </ul>
        )}
        <Link href="/owner/problems" className="text-sm font-semibold text-[var(--accent-text)]">All problems</Link>
      </section>
    </div>
  );
}
