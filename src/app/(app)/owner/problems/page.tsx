import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { TZ, addDays, prettyDate, todayISO } from "@/lib/util";
import { resolveProblem } from "@/app/actions";
import Icon from "@/components/Icon";

export const metadata = { title: "Problems" };
export const dynamic = "force-dynamic";

type P = { id: number; client_id: number; address: string; name: string; kind: string; note: string | null; photo: string | null; status: string; resolution: string | null; who: string | null; resolver: string | null; created_at: Date; resolved_at: Date | null };

/** Crew reports (damaged can, HOA warning…) and skip proof photos. */
export default async function Problems({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireOwner();
  const { show = "open" } = await searchParams;
  const sql = await db();
  const rows = await sql<P[]>`
    select p.id, p.client_id, c.address, c.name, p.kind, p.note, p.photo, p.status, p.resolution, u.name as who, r.name as resolver, p.created_at, p.resolved_at
    from problem_reports p join clients c on c.id = p.client_id left join users u on u.id = p.user_id left join users r on r.id = p.resolved_by
    where (${show} = 'all' or p.status = ${show}) order by p.status = 'open' desc, p.created_at desc limit 100`;
  const [{ open }] = await sql<{ open: number }[]>`select count(*)::int as open from problem_reports where status = 'open'`;
  const skips = await sql<{ client_id: number; address: string; skip_reason: string; note: string | null; photo: string; who: string | null; service_date: string; kind: string }[]>`
    select s.client_id, c.address, s.skip_reason, s.note, s.photo, u.name as who, to_char(s.service_date,'YYYY-MM-DD') as service_date, s.kind
    from services s join clients c on c.id = s.client_id left join users u on u.id = s.user_id
    where s.status = 'skipped' and s.photo is not null and s.service_date >= ${addDays(todayISO(), -7)} order by s.created_at desc limit 30`;
  const t = (d: Date) => new Date(d).toLocaleString("en-US", { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <div className="space-y-4 max-w-3xl">
      <div><h1 className="h1">Problems</h1><p className="muted">What the crew reported at the house. Resolve each one once it&apos;s handled.</p></div>
      <div className="flex gap-2">
        {([["open", `Open · ${open}`], ["resolved", "Resolved"], ["all", "All"]] as const).map(([v, l]) => (
          <Link key={v} href={`?show=${v}`} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold border ${show === v ? "bg-[var(--accent)] text-white border-transparent" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>{l}</Link>
        ))}
      </div>
      {rows.length === 0 && <div className="card text-center py-10"><Icon name="check" size={28} className="mx-auto text-[var(--accent-text)]" /><p className="mt-2 font-semibold">{show === "open" ? "No open problems" : "Nothing here"}</p><p className="muted">The crew can report one from any stop with Report a problem.</p></div>}
      <ul className="space-y-3">
        {rows.map((p) => (
          <li key={p.id} className={`card space-y-3 ${p.status === "open" ? "border-amber-300" : "opacity-80"}`}>
            <div className="flex items-start gap-3">
              <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${p.status === "open" ? "bg-amber-500" : "bg-[var(--border-strong)]"}`} />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{p.kind}</div>
                <Link href={`/owner/customers/${p.client_id}`} className="text-sm text-[var(--text-2)] hover:underline">{p.address} · {p.name}</Link>
                <div className="text-xs text-[var(--muted)]">Reported by {p.who || "someone"} · {t(p.created_at)}</div>
              </div>
              {p.photo && (
                <a href={p.photo} target="_blank" rel="noreferrer" className="shrink-0 h-16 w-16 overflow-hidden rounded-lg border border-[var(--border)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.photo} alt={`Photo for ${p.kind}`} className="h-full w-full object-cover" />
                </a>
              )}
            </div>
            {p.note && <p className="rounded-xl bg-[var(--surface-2)] px-3 py-2 text-sm">{p.note}</p>}
            {p.status === "open" ? (
              <form action={resolveProblem} className="flex gap-2">
                <input type="hidden" name="id" value={p.id} />
                <input name="resolution" className="input py-2 text-sm" placeholder="What you did (optional)" maxLength={500} />
                <button className="btn-primary py-2 shrink-0"><Icon name="check" size={16} />Resolve</button>
              </form>
            ) : (
              <div className="flex items-center justify-between gap-2 text-sm text-[var(--muted)]">
                <span>Resolved{p.resolver ? ` by ${p.resolver}` : ""}{p.resolved_at ? ` · ${t(p.resolved_at)}` : ""}{p.resolution ? ` · ${p.resolution}` : ""}</span>
                <form action={resolveProblem}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="reopen" value="1" /><button className="font-semibold hover:text-[var(--text)]">Reopen</button></form>
              </div>
            )}
          </li>
        ))}
      </ul>

      {skips.length > 0 && (
        <section className="space-y-2">
          <h2 className="h2">Skip photos · last 7 days</h2>
          <p className="text-sm text-[var(--muted)]">The crew has to take a picture when they skip for a locked gate or no access.</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {skips.map((s, i) => (
              <li key={i} className="card p-3 flex gap-3">
                <a href={s.photo} target="_blank" rel="noreferrer" className="shrink-0 h-16 w-16 overflow-hidden rounded-lg border border-[var(--border)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.photo} alt={`Skip photo at ${s.address}`} className="h-full w-full object-cover" />
                </a>
                <div className="min-w-0 text-sm"><Link href={`/owner/customers/${s.client_id}`} className="font-semibold hover:underline block truncate">{s.address}</Link><div className="text-[var(--muted)]">{s.skip_reason}{s.note ? `: ${s.note}` : ""}</div><div className="text-xs text-[var(--muted)]">{s.who || "Crew"} · {prettyDate(s.service_date)} · {s.kind === "out" ? "to the curb" : "back up"}</div></div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
