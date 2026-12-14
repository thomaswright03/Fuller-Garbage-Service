import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { stopsFor, type Stop } from "@/lib/stops";
import { TZ, prettyDate, todayISO } from "@/lib/util";
import Icon from "@/components/Icon";
import Avatar from "@/components/Avatar";
import MoveStop from "@/components/MoveStop";

type Crew = { id: number; name: string; avatar: string | null; zones: string | null; on_clock: boolean; last_at: Date | null };

export const metadata = { title: "Dispatch" };

export default async function Dispatch() {
  const me = await requireOwner();
  const sql = await db();
  const date = todayISO();
  const crew = await sql<Crew[]>`
    select u.id, u.name, u.avatar,
      (select string_agg(z.name, ', ' order by z.name) from employee_zones ez join zones z on z.id = ez.zone_id where ez.user_id = u.id) as zones,
      exists(select 1 from time_entries t where t.user_id = u.id and t.end_at is null) as on_clock,
      (select max(s.created_at) from services s where s.user_id = u.id and s.service_date = ${date}) as last_at
    from users u where u.active and u.role = 'employee' order by u.name`;
  const runs = await Promise.all(crew.map(async (c) => ({ c, out: await stopsFor(date, "out", me, null, { forUserId: c.id }), back: await stopsFor(date, "in", me, null, { forUserId: c.id }) })));
  const [allOut, allIn] = await Promise.all([stopsFor(date, "out", me), stopsFor(date, "in", me)]);
  const covered = new Set(runs.flatMap((r) => [...r.out, ...r.back].map((s) => s.id)));
  const nobody = [...allOut.map((s) => ({ s, kind: "out" as const })), ...allIn.map((s) => ({ s, kind: "in" as const }))].filter((x) => !covered.has(x.s.id) && x.s.status === "todo");
  const skipped = [...allOut.map((s) => ({ s, kind: "out" as const })), ...allIn.map((s) => ({ s, kind: "in" as const }))].filter((x) => x.s.status === "skipped");
  const people = crew.map((c) => ({ id: c.id, name: c.name }));
  const t = (d: Date | string | null) => (d ? new Date(d).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }) : "");
  const runLabel = (k: "out" | "in") => (k === "out" ? "To the curb" : "Back up");

  return (
    <div className="space-y-4 max-w-3xl">
      <div>
        <p className="muted">{prettyDate(date)}</p>
        <h1 className="h1">Dispatch</h1>
        <p className="muted">Who&apos;s out, how far along, and anything that needs you.</p>
      </div>

      {(nobody.length > 0 || skipped.length > 0) && (
        <div className="card space-y-3 border-amber-300">
          <div className="flex items-center gap-2 font-semibold"><Icon name="flag" size={17} className="text-amber-600" />Needs attention</div>
          {skipped.length === 0 && <p className="text-sm text-[var(--muted)]">No skipped stops today.</p>}
          <ul className="divide-y divide-[var(--border)]">
            {skipped.map(({ s, kind }) => (
              <AttnRow key={`s${s.id}${kind}`} s={s} kind={kind} date={date} people={people}
                line={`${runLabel(kind)} · skipped by ${s.worker ?? "someone"} at ${t(s.done_at)} · ${s.skip_reason}${s.note ? `: ${s.note}` : ""}`} tone="amber" />
            ))}
          </ul>
          {nobody.length > 0 && (
            <details className="group rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
              <summary className="cursor-pointer list-none px-3 py-2.5 text-sm font-medium flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-red-500" />{nobody.length} {nobody.length === 1 ? "house has" : "houses have"} no one on them today
                <Icon name="chevronRight" size={15} className="ml-auto transition-transform group-open:rotate-90 text-[var(--muted)]" />
              </summary>
              <p className="px-3 pb-2 text-xs text-[var(--muted)]">Their zone has no crew member (or they have no zone). Move them to someone, or give the zone a crew member on the Team page.</p>
              <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)] px-3">
                {nobody.map(({ s, kind }) => (
                  <AttnRow key={`n${s.id}${kind}`} s={s} kind={kind} date={date} people={people} line={`${runLabel(kind)} · ${s.zone_name ? `no one on ${s.zone_name}` : "no zone"}`} tone="red" />
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {crew.length === 0 && <div className="card muted">No can crew yet. Add one on the Team page with the role Can crew.</div>}

      <div className="grid gap-3 sm:grid-cols-2">
        {runs.map(({ c, out, back }) => {
          const left = [...out.map((s) => ({ s, kind: "out" as const })), ...back.map((s) => ({ s, kind: "in" as const }))].filter((x) => x.s.status === "todo");
          return (
            <div key={c.id} className="card space-y-3">
              <div className="flex items-center gap-3">
                <Avatar name={c.name} src={c.avatar} className="h-10 w-10 bg-[var(--accent-soft)] text-[var(--accent-text)] text-sm font-semibold" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{c.name}</div>
                  <div className="text-xs text-[var(--muted)] truncate">{c.zones || "No zone yet"}</div>
                </div>
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ${c.on_clock ? "bg-[var(--accent-soft)] text-[var(--accent-text)]" : "bg-[var(--surface-2)] text-[var(--muted)]"}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${c.on_clock ? "bg-green-500 animate-pulse" : "bg-gray-400"}`} />{c.on_clock ? "On the clock" : c.last_at ? `Last stop ${t(c.last_at)}` : "Not started"}
                </span>
              </div>
              <Bar label="To the curb" stops={out} />
              <Bar label="Back up" stops={back} />
              <div className="flex items-center justify-between text-sm">
                <Link href={`/crew?u=${c.id}`} className="font-semibold text-[var(--accent-text)]">Open run →</Link>
                <Link href={`/crew/map?u=${c.id}`} className="text-[var(--muted)] hover:text-[var(--text)]">Map</Link>
              </div>
              {left.length > 0 && (
                <details className="group rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                  <summary className="cursor-pointer list-none px-3 py-2 text-sm font-medium flex justify-between">{left.length} still to do<Icon name="chevronRight" size={15} className="transition-transform group-open:rotate-90 text-[var(--muted)]" /></summary>
                  <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                    {left.map(({ s, kind }) => (
                      <li key={`${s.id}${kind}`} className="flex items-center gap-2 px-3 py-2 text-sm">
                        <div className="min-w-0 flex-1"><div className="truncate font-medium">{s.address}</div><div className="text-xs text-[var(--muted)]">{runLabel(kind)}{s.assigned_name ? " · moved here" : ""}</div></div>
                        <MoveStop clientId={s.id} date={date} kind={kind} people={people} value={s.assigned_to} />
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Bar({ label, stops }: { label: string; stops: Stop[] }) {
  const done = stops.filter((s) => s.status === "done").length;
  const skip = stops.filter((s) => s.status === "skipped").length;
  const n = stops.length || 1;
  return (
    <div>
      <div className="flex justify-between text-xs"><span className="font-medium">{label}</span><span className="num text-[var(--muted)]">{done + skip}/{stops.length}{skip ? ` · ${skip} skipped` : ""}</span></div>
      <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-[var(--border)]">
        <span className="bg-[var(--accent)] transition-all" style={{ width: `${(done / n) * 100}%` }} />
        <span className="bg-amber-500" style={{ width: `${(skip / n) * 100}%` }} />
      </div>
    </div>
  );
}

function AttnRow({ s, kind, date, people, line, tone }: { s: Stop; kind: "out" | "in"; date: string; people: { id: number; name: string }[]; line: string; tone: "amber" | "red" }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className={`h-2 w-2 shrink-0 rounded-full ${tone === "amber" ? "bg-amber-500" : "bg-red-500"}`} />
      <div className="min-w-0 flex-1">
        <Link href={`/clients/${s.id}`} className="font-medium truncate block hover:underline">{s.address}</Link>
        <div className="text-xs text-[var(--muted)]">{line}</div>
      </div>
      <MoveStop clientId={s.id} date={date} kind={kind} people={people} value={s.assigned_to} reopen={s.status === "skipped"} />
    </li>
  );
}
