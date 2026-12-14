import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { coverage, pickupDays, runsFor, type RunState, type Slot } from "@/lib/crewStatus";
import { addDays, colorName, prettyDate, startOfWeek, todayISO, TZ } from "@/lib/util";
import { ownerSettings, prettyTime } from "@/lib/owner";
import { resolveProblem } from "@/app/actions";
import AutoRefresh from "@/components/AutoRefresh";
import CoverRun from "@/components/CoverRun";
import Icon from "@/components/Icon";

export const metadata = { title: "Status" };
export const dynamic = "force-dynamic";

const time = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ }) : null);
const TONE: Record<RunState, string> = {
  Done: "bg-[color-mix(in_srgb,var(--accent)_18%,var(--surface))] text-[var(--accent-text)]",
  "In progress": "bg-amber-100 text-amber-800",
  "Not started": "bg-[var(--surface-2,rgba(0,0,0,.05))] text-[var(--muted)]",
  Late: "bg-red-100 text-red-700",
  "Not finished": "bg-red-100 text-red-700",
};

/**
 * Status page. First question: for the next two weeks, does every curb run and back-up run have someone on it?
 * Below that: today's (or yesterday's) runs live, this week by person, and what the crew reported.
 */
export default async function CrewStatus({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const me = await requireOwner();
  const sql = await db();
  const today = todayISO();
  const yesterday = (await searchParams).day === "yesterday";
  const date = yesterday ? addDays(today, -1) : today;
  const [slots, runs, lastNight, settings] = await Promise.all([coverage(14), runsFor(date, me), yesterday ? Promise.resolve([]) : runsFor(addDays(today, -1), me), ownerSettings()]);
  const missedLastNight = lastNight.filter((r) => r.kind === "out" && r.state === "Not finished");

  const crewAll = await sql<{ id: number; name: string }[]>`select id, name from users where active and role = 'employee' order by name`;
  const zones = await sql<{ id: number; name: string; color: string; pickup_day: string | null; n: number }[]>`
    select z.id, z.name, z.color, z.pickup_day, (select count(*)::int from clients c where c.zone_id = z.id and c.status = 'active') as n
    from zones z order by z.name`;
  const links = await sql<{ zone_id: number; user_id: number }[]>`select zone_id, user_id from employee_zones`;
  const problems = await sql<{ id: number; client_id: number; address: string; note: string | null; who: string | null; kind: string; at: string; status: string; photo: string | null }[]>`
    select p.id, p.client_id, c.address, p.note, u.name as who, p.kind, p.created_at as at, p.status, p.photo
    from problem_reports p join clients c on c.id = p.client_id left join users u on u.id = p.user_id
    where p.status = 'open' or p.service_date = ${date} order by p.status = 'open' desc, p.created_at desc limit 30`;
  const skipPhotos = await sql<{ client_id: number; kind: string; photo: string }[]>`select client_id, kind, photo from services where service_date = ${date} and status = 'skipped' and photo is not null and coalesce(photo_at, created_at) > now() - interval '24 hours'`;
  const holds = await sql<{ address: string; end_date: string }[]>`
    select c.address, to_char(h.end_date, 'YYYY-MM-DD') as end_date from customer_holds h join clients c on c.id = h.client_id
    where c.status = 'active' and ${date}::date between h.start_date and h.end_date order by c.address`;

  // ---- Two-week coverage ----
  const open = slots.filter((s) => !s.who.length);
  const days = [...new Set(slots.map((s) => s.date))];
  const label = (s: { date: string; kind: string }) => (s.kind === "out" ? "Curb run" : "Back-up run");
  const when = (d: string) => (d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : prettyDate(d));

  // ---- This week, by person (follows holiday weeks) ----
  const week0 = startOfWeek(today), week = Array.from({ length: 7 }, (_, i) => addDays(week0, i));
  const dayOf = await pickupDays(week0, 8);
  const doneWeek = await sql<{ user_id: number; n: number }[]>`select user_id, count(*)::int as n from services where status = 'done' and service_date between ${week0} and ${week[6]} and user_id is not null group by user_id`;

  const all = runs.flatMap((r) => r.stops);
  const workers = new Set(all.filter((s) => s.status !== "todo" && s.worker).map((s) => s.worker));
  const bad = runs.filter((r) => r.state === "Late" || r.state === "Not finished").length;
  const summary = [
    { n: `${runs.filter((r) => r.state === "Done").length}/${runs.length}`, t: "runs done" },
    { n: `${all.filter((s) => s.status === "done").length}/${all.length}`, t: "stops done" },
    { n: bad, t: yesterday ? (bad === 1 ? "run not finished" : "runs not finished") : bad === 1 ? "run late" : "runs late", red: bad > 0 },
    { n: all.filter((s) => s.status === "skipped").length, t: "skipped", warn: all.some((s) => s.status === "skipped") },
    { n: workers.size, t: yesterday ? "crew worked" : "crew working" },
  ];
  const runLabel = (kind: "out" | "in") => (kind === "in" ? `Back-up run (${yesterday ? "yesterday" : "today"})` : `Curb run (${yesterday ? "last night" : "tonight"})`);

  return (
    <div className="space-y-8">
      <div><h1 className="h1">Status page</h1><p className="muted">Is every curb run and back-up run covered for the next two weeks, and how are today&apos;s runs going?</p></div>

      {/* ---------- 1. Next two weeks ---------- */}
      <section className="min-w-0 space-y-3">
        <div className={`flex flex-wrap items-center gap-4 rounded-2xl border-2 p-5 ${slots.length === 0 ? "border-[var(--border)]" : open.length ? "border-red-500/50 bg-red-500/10" : "border-emerald-500/40 bg-emerald-500/10"}`}>
          <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-full text-xl font-black ${slots.length === 0 ? "bg-[var(--surface-2)] text-[var(--muted)]" : open.length ? "bg-red-500 text-white" : "bg-emerald-500 text-white"}`}>{slots.length === 0 ? "–" : open.length ? "!" : <Icon name="check" size={24} />}</span>
          <div className="min-w-0 flex-1 basis-56">
            <div className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">Next 2 weeks · {prettyDate(today)} – {prettyDate(addDays(today, 13))}</div>
            <div className="text-xl font-bold">{slots.length === 0 ? "No runs scheduled yet" : open.length ? `${open.length} of ${slots.length} runs have nobody on them` : `All ${slots.length} runs are covered`}</div>
            <div className="text-sm text-[var(--text-2)]">{slots.length === 0 ? "Runs show up here once customers are in zones." : open.length ? "Pick a person on each red run below, or give the zone a regular crew member." : "Every curb run (cans out) and back-up run (cans back in) has a crew member."}</div>
          </div>
          {open.length > 0 && <Link href="/owner/zones/crew" className="btn-primary py-2">Assign crew to zones</Link>}
        </div>

        {days.map((d) => {
          const mine = slots.filter((s) => s.date === d);
          const missing = mine.filter((s) => !s.who.length).length;
          return (
            <details key={d} open={missing > 0 || d === days[0]} className="card !p-0">
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-black ${missing ? "bg-red-500 text-white" : "bg-emerald-500 text-white"}`}>{missing ? "!" : <Icon name="check" size={13} />}</span>
                <b className="min-w-28">{when(d)}</b>
                <span className="text-sm text-[var(--muted)]">{[...new Set(mine.map(label))].join(" + ")} · {mine.length - missing} of {mine.length} covered</span>
                <span className="ml-auto text-sm font-semibold text-red-600">{missing > 0 ? `${missing} with nobody` : ""}</span>
              </summary>
              <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                {mine.map((s: Slot) => (
                  <li key={s.kind + String(s.zoneId)} className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 text-sm ${s.who.length ? "" : "bg-red-500/5"}`}>
                    <span className="w-24 shrink-0 text-xs font-semibold text-[var(--muted)]">{label(s)}</span>
                    <span className="flex min-w-0 flex-1 basis-48 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} /><span className="truncate font-medium">{s.zone}</span><span className="shrink-0 text-xs text-[var(--muted)]">{s.houses} {s.houses === 1 ? "house" : "houses"}</span></span>
                    {s.zoneId == null ? <Link href="/owner/zones/stragglers" className="font-semibold text-red-600">Put them in a zone ›</Link>
                      : s.who.length ? <span className="flex items-center gap-1.5 font-medium"><Icon name="check" size={14} className="text-emerald-600" />{s.who.join(", ")}{s.cover && <span className="text-xs font-normal text-[var(--muted)]">covering</span>}</span>
                      : <span className="font-semibold text-red-600">Nobody</span>}
                    {s.zoneId != null && (!s.who.length || s.cover) && <CoverRun zoneId={s.zoneId} date={s.date} kind={s.kind} crew={crewAll} coveredBy={s.cover?.id ?? null} />}
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </section>

      {/* ---------- 2. Today / yesterday, live ---------- */}
      <section className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div><h2 className="h2">{yesterday ? "Yesterday" : "Today"} · {prettyDate(date)}</h2><p className="text-sm text-[var(--muted)]">{yesterday ? "How yesterday's runs ended." : `Curb runs should be done by ${prettyTime(settings.alert_out)}, back-up runs by ${prettyTime(settings.alert_in)}.`}</p></div>
          <div className="flex items-center gap-3">
            {!yesterday && <AutoRefresh seconds={30} />}
            <div className="flex rounded-full border border-[var(--border)] p-0.5 text-sm font-semibold">
              <Link href="?day=yesterday" className={`rounded-full px-3 py-1 ${yesterday ? "bg-[var(--accent)] text-white" : ""}`}>Yesterday</Link>
              <Link href="?" className={`rounded-full px-3 py-1 ${yesterday ? "" : "bg-[var(--accent)] text-white"}`}>Today</Link>
            </div>
          </div>
        </div>
        {missedLastNight.length > 0 && (
          <Link href="?day=yesterday" className="flex items-center gap-3 rounded-2xl border-2 border-red-500/50 bg-red-500/10 p-4">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-red-500 font-black text-white">!</span>
            <span className="min-w-0 flex-1"><b className="block">Last night&apos;s curb run wasn&apos;t finished in {missedLastNight.length} {missedLastNight.length === 1 ? "zone" : "zones"}</b><span className="block truncate text-sm text-[var(--text-2)]">{missedLastNight.map((r) => `${r.zone} (${r.left} left)`).join(" · ")}</span></span>
            <span className="shrink-0 text-sm font-semibold">See yesterday ›</span>
          </Link>
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {summary.map((x) => <div key={x.t} className="stat-tile px-3 py-2.5"><div className={`text-2xl font-bold num ${x.red ? "text-red-600" : x.warn ? "text-amber-600" : ""}`}>{x.n}</div><div className="text-xs text-[var(--muted)]">{x.t}</div></div>)}
        </div>
        {runs.length === 0 && <p className="card muted">No runs {yesterday ? "yesterday" : "today or tonight"}.{!yesterday && slots[0] ? ` Next: ${label(slots[0]).toLowerCase()} ${when(slots[0].date).toLowerCase()}.` : ""}</p>}
        <div className="grid gap-3 lg:grid-cols-2">
          {runs.map((r) => {
            const total = r.stops.length;
            const last = r.stops.filter((x) => x.done_at).map((x) => new Date(x.done_at as string)).sort((a, b) => +b - +a)[0];
            const who = [...new Set(r.stops.filter((x) => x.status !== "todo" && x.worker).map((x) => x.worker!.split(" ")[0]))];
            const crew = r.zoneId == null ? [] : crewAll.filter((u) => links.some((l) => l.zone_id === r.zoneId && l.user_id === u.id)).map((u) => u.name.split(" ")[0]);
            const todo = r.stops.filter((x) => x.status === "todo");
            const coverId = todo.length && todo.every((x) => x.assigned_to && x.assigned_to === todo[0].assigned_to) ? todo[0].assigned_to : null;
            const coverName = coverId ? todo[0].assigned_name : null;
            const red = r.state === "Late" || r.state === "Not finished";
            return (
              <div key={r.key} className={`card space-y-2 ${red ? "ring-2 ring-red-500/60" : ""}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="flex items-center gap-2 font-semibold"><span className="h-3 w-3 shrink-0 rounded-full" style={{ background: r.color }} /><span className="truncate">{r.zone}</span></h3>
                    <p className="mt-0.5 text-xs text-[var(--muted)]"><b className="text-[var(--text)]">{runLabel(r.kind)}</b> · {r.zoneId == null ? <Link href="/owner/zones/stragglers" className="font-semibold text-red-600">not on anyone&apos;s run: put them in a zone</Link> : coverName ? `${coverName.split(" ")[0]} covering` : crew.length ? crew.join(", ") : <span className="font-semibold text-red-600">nobody assigned</span>}</p>
                  </div>
                  <span className={`pill shrink-0 text-xs font-semibold ${TONE[r.state]}`}>{r.state}</span>
                </div>
                <div className="flex h-2 overflow-hidden rounded-full bg-[var(--border)]">
                  <span className="h-full bg-[var(--accent)]" style={{ width: `${(r.done / total) * 100}%` }} />
                  <span className="h-full bg-amber-500" style={{ width: `${(r.skipped / total) * 100}%` }} />
                </div>
                <div className="flex flex-wrap gap-x-3 text-xs text-[var(--muted)]"><span><b className="text-[var(--text)] num">{r.done}</b> done</span><span><b className="text-[var(--text)] num">{r.skipped}</b> skipped</span><span><b className="text-[var(--text)] num">{r.left}</b> left</span>{who.length > 0 && <span>· {who.join(", ")}</span>}<span className="ml-auto">{last ? `Last ${time(last)}` : ""}</span></div>
                {r.skipped > 0 && (
                  <ul className="space-y-1.5 text-xs">
                    {r.stops.filter((x) => x.status === "skipped").map((x) => {
                      const pic = skipPhotos.find((p) => p.client_id === x.id && p.kind === r.kind)?.photo;
                      return (
                        <li key={x.id} className="flex items-center gap-2">
                          {pic && <a href={pic} target="_blank" rel="noreferrer" className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-[var(--border)]">{/* Photos are small data URLs already; the image optimizer can't help. */}{/* eslint-disable-line @next/next/no-img-element */}<img src={pic} alt={`Skip photo, ${x.address.split(",")[0]}`} className="h-full w-full object-cover" /></a>}
                          <span><b>{x.address.split(",")[0]}</b> · skipped: {x.skip_reason || "no reason"}{x.note ? ` · ${x.note}` : ""}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {!yesterday && r.zoneId != null && r.left > 0 && <CoverRun zoneId={r.zoneId} date={r.date} kind={r.kind} crew={crewAll} coveredBy={coverId} />}
              </div>
            );
          })}
        </div>
        {holds.length > 0 && <p className="text-xs text-[var(--muted)]"><b className="text-[var(--text-2)]">{holds.length} on hold</b> (vacation, not on any run): {holds.slice(0, 6).map((h) => `${h.address.split(",")[0]} until ${prettyDate(h.end_date)}`).join(" · ")}{holds.length > 6 ? ` + ${holds.length - 6} more` : ""}</p>}
      </section>

      <div className="grid gap-8 lg:grid-cols-2 lg:items-start">
        {/* ---------- 3. This week by person ---------- */}
        <section className="min-w-0 space-y-3">
          <div><h2 className="h2">Can crew this week · {crewAll.length}</h2><p className="text-sm text-[var(--muted)]">{prettyDate(week[0])} – {prettyDate(week[6])}: each person&apos;s runs, day by day.</p></div>
          {crewAll.length === 0 && <p className="card muted">No can crew yet. Invite someone on Employees.</p>}
          {crewAll.map((u) => {
            const mine = zones.filter((z) => z.n > 0 && links.some((l) => l.zone_id === z.id && l.user_id === u.id));
            // A zone picked up on day D: curb run the evening before, back-up run that day.
            const jobs = week.flatMap((d) => [
              ...mine.filter((z) => z.pickup_day && z.pickup_day === dayOf.get(addDays(d, 1))).map((z) => ({ d, z, kind: "Curb run" })),
              ...mine.filter((z) => z.pickup_day && z.pickup_day === dayOf.get(d)).map((z) => ({ d, z, kind: "Back-up run" })),
            ]);
            const stops = jobs.reduce((a, j) => a + j.z.n, 0);
            const done = doneWeek.find((x) => x.user_id === u.id)?.n || 0;
            return (
              <div key={u.id} className="card min-w-0 space-y-2.5">
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--surface-2,rgba(0,0,0,.05))] text-sm font-bold">{u.name.charAt(0)}</span>
                  <div className="min-w-0 flex-1"><div className="truncate font-semibold">{u.name}</div><div className="text-xs text-[var(--muted)]">{mine.length ? `${mine.length} ${mine.length === 1 ? "zone" : "zones"} · ${jobs.length} runs this week` : "No zones"}</div></div>
                  <div className="text-right"><div className="font-bold num">{done}<span className="font-medium text-[var(--muted)]"> / {stops}</span></div><div className="text-xs text-[var(--muted)]">stops done this week</div></div>
                </div>
                {jobs.length === 0 ? <p className="rounded-xl bg-[var(--surface-2,rgba(0,0,0,.04))] px-3 py-2 text-xs text-[var(--muted)]">Nothing this week. Give them a zone on <Link href="/owner/zones/crew" className="font-semibold text-[var(--accent-text)]">Assign crew</Link>.</p> : (
                  <ul className="space-y-1">
                    {week.filter((d) => jobs.some((j) => j.d === d)).map((d) => (
                      <li key={d} className={`flex gap-3 rounded-xl px-2.5 py-1.5 text-xs ${d === today ? "bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))]" : ""}`}>
                        <span className="w-10 shrink-0 font-semibold">{prettyDate(d).slice(0, 3)}{d === today ? "·" : ""}</span>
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

        {/* ---------- 4. Problems ---------- */}
        <section className="min-w-0 space-y-3">
          <div className="flex items-baseline justify-between gap-2"><h2 className="h2">Problems reported · {problems.filter((p) => p.status === "open").length} open</h2><Link href="/owner/problems?show=all" className="text-sm font-semibold text-[var(--accent-text)]">All problems</Link></div>
          {problems.length === 0 ? <p className="card muted">Nothing open and nothing reported {yesterday ? "yesterday" : "today"}.</p> : (
            <ul className="space-y-2">
              {problems.map((p) => (
                <li key={p.id} className={`card space-y-2 ${p.status === "open" ? "border-amber-300" : "opacity-75"}`}>
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">{p.kind}{p.status !== "open" && <span className="ml-2 text-xs font-medium text-[var(--muted)]">resolved</span>}</div>
                      <Link href={`/owner/customers/${p.client_id}`} className="text-sm text-[var(--text-2)] hover:underline">{p.address.split(",")[0]}</Link>
                      <div className="text-xs text-[var(--muted)]">{p.who || "Crew"} · {new Date(p.at).toLocaleString("en-US", { timeZone: TZ, weekday: "short", hour: "numeric", minute: "2-digit" })}</div>
                    </div>
                    {p.photo && <a href={p.photo} target="_blank" rel="noreferrer" className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-[var(--border)]">{/* Photos are small data URLs already; the image optimizer can't help. */}{/* eslint-disable-line @next/next/no-img-element */}<img src={p.photo} alt={`Photo for ${p.kind}`} className="h-full w-full object-cover" /></a>}
                  </div>
                  {p.note && <p className="rounded-xl bg-[var(--surface-2)] px-3 py-2 text-sm">{p.note}</p>}
                  {p.status === "open" && (
                    <form action={resolveProblem} className="flex gap-2">
                      <input type="hidden" name="id" value={p.id} />
                      <input name="resolution" className="input py-2 text-sm" placeholder="What you did (optional)" maxLength={500} aria-label="What you did" />
                      <button className="btn-primary shrink-0 py-2"><Icon name="check" size={16} />Resolve</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
