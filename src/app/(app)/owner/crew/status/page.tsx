import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { stopsFor, type Stop } from "@/lib/stops";
import { colorName, prettyDate, todayISO, TZ } from "@/lib/util";
import AutoRefresh from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

type Run = { key: string; zoneId: number | null; zone: string; color: string; kind: "out" | "in"; stops: Stop[] };

const time = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ }) : null);

/** Can crew status: today's back-up runs and tonight's curb runs, zone by zone, live. */
export default async function CrewStatus() {
  const me = await requireOwner();
  const sql = await db();
  const today = todayISO();
  const [inStops, outStops] = await Promise.all([stopsFor(today, "in", me), stopsFor(today, "out", me)]);
  const crewLinks = await sql<{ zone_id: number; name: string }[]>`select ez.zone_id, u.name from employee_zones ez join users u on u.id = ez.user_id where u.active order by u.name`;
  const problems = await sql<{ id: number; address: string; note: string | null; who: string | null; kind: string; at: string }[]>`
    select p.id, c.address, p.note, u.name as who, p.kind, p.created_at as at from problem_reports p join clients c on c.id = p.client_id left join users u on u.id = p.user_id
    where p.service_date = ${today} or (p.status = 'open' and p.created_at > now() - interval '2 days') order by p.created_at desc limit 20`;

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
  const summary = [
    { n: `${runs.filter((r) => state(r) === "Done").length}/${runs.length}`, t: "runs done" },
    { n: `${all.filter((s) => s.status === "done").length}/${all.length}`, t: "stops done" },
    { n: all.filter((s) => s.status === "skipped").length, t: "skipped", warn: all.some((s) => s.status === "skipped") },
    { n: workers.size, t: "crew working" },
  ];
  const tone: Record<string, string> = { Done: "bg-[color-mix(in_srgb,var(--accent)_18%,var(--surface))] text-[var(--accent-text)]", "In progress": "bg-amber-100 text-amber-800", "Not started": "bg-[var(--surface-2,rgba(0,0,0,.05))] text-[var(--muted)]" };

  const section = (kind: "in" | "out", title: string, sub: string) => {
    const rs = runs.filter((r) => r.kind === kind);
    return (
      <section className="space-y-3">
        <div><h2 className="h2">{title}</h2><p className="text-sm text-[var(--muted)]">{sub}</p></div>
        {rs.length === 0 && <p className="card muted">No stops on this run.</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {rs.map((r) => {
            const done = count(r, "done"), skipped = count(r, "skipped"), total = r.stops.length;
            const crew = crewLinks.filter((c) => c.zone_id === r.zoneId).map((c) => c.name.split(" ")[0]);
            const last = r.stops.filter((s) => s.done_at).map((s) => new Date(s.done_at as unknown as string)).sort((a, b) => +b - +a)[0];
            const who = [...new Set(r.stops.filter((s) => s.status !== "todo" && s.worker).map((s) => s.worker!.split(" ")[0]))];
            const st = state(r);
            return (
              <div key={r.key} className="card space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="flex items-center gap-2 font-semibold"><span className="h-3 w-3 shrink-0 rounded-full" style={{ background: r.color }} /><span className="truncate">{r.zone}</span></h3>
                    <p className="mt-0.5 text-xs text-[var(--muted)]">{crew.length ? `Assigned: ${crew.join(", ")}` : <span className="font-semibold text-amber-600">Nobody assigned</span>}{who.length ? ` · Working: ${who.join(", ")}` : ""}</p>
                  </div>
                  <span className={`pill shrink-0 text-[11px] font-semibold ${tone[st]}`}>{st}</span>
                </div>
                <div className="flex h-2.5 overflow-hidden rounded-full bg-[var(--border)]">
                  <span className="h-full bg-[var(--accent)]" style={{ width: `${(done / total) * 100}%` }} />
                  <span className="h-full bg-amber-500" style={{ width: `${(skipped / total) * 100}%` }} />
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--muted)]">
                  <span><b className="text-[var(--text)] num">{done}</b> done</span>
                  <span><b className="text-[var(--text)] num">{skipped}</b> skipped</span>
                  <span><b className="text-[var(--text)] num">{total - done - skipped}</b> left</span>
                  <span className="ml-auto">{last ? `Last stop ${time(last)}` : "No stops yet"}</span>
                </div>
                {skipped > 0 && (
                  <ul className="space-y-1 rounded-xl bg-[var(--surface-2,rgba(0,0,0,.04))] p-2 text-xs">
                    {r.stops.filter((s) => s.status === "skipped").map((s) => <li key={s.id}><b>{s.address.split(",")[0]}</b> · {s.skip_reason || "no reason"}{s.note ? ` · “${s.note}”` : ""}</li>)}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><h1 className="h1">Can crew status</h1><p className="muted">{prettyDate(today)}: who&apos;s out, how far along each zone is, and anything skipped.</p></div>
        <AutoRefresh seconds={30} />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {summary.map((x) => <div key={x.t} className="stat-tile px-3 py-2.5"><div className={`text-2xl font-bold num ${x.warn ? "text-amber-600" : ""}`}>{x.n}</div><div className="text-xs text-[var(--muted)]">{x.t}</div></div>)}
      </div>
      {section("in", "Back-up run (today)", "Bringing cans back up after today's pickup.")}
      {section("out", "Curb run (tonight)", "Taking cans to the curb for tomorrow's pickup.")}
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
