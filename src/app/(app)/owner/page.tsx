import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { ownerAlerts, snapshot } from "@/lib/owner";
import { money, prettyDate, todayISO } from "@/lib/util";
import Icon from "@/components/Icon";
import { holidayInWeek } from "@/lib/holidays";
import { addDays } from "@/lib/util";

export const metadata = { title: "Owner" };
export const dynamic = "force-dynamic";

/** Owner dashboard: the business at a glance. */
export default async function OwnerDashboard() {
  const me = await requireOwner();
  const [s, alerts] = await Promise.all([snapshot(me), ownerAlerts(me)]);
  const hol = holidayInWeek(todayISO()) || holidayInWeek(addDays(todayISO(), 1));
  const maxRev = Math.max(1, ...s.months.map((m) => m.revenue));
  const maxSign = Math.max(1, ...s.months.map((m) => Math.max(m.signups, m.cancels)));
  return (
    <div className="space-y-5">
      <div>
        <p className="muted">{prettyDate(todayISO())}</p>
        <h1 className="h1">Hi, {me.name.split(" ")[0]}</h1>
      </div>

      {hol && (
        <Link href="/owner/crew" className="flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
          <Icon name="calendar" size={17} />Holiday week: pickup moved. No pickup on {hol.name} ({prettyDate(hol.date)}); later pickups that week run a day late. Crew runs already follow it.
        </Link>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Active customers" value={String(s.active)} sub={s.paused ? `${s.paused} paused` : "paying monthly"} href="/owner/customers" />
        <Stat label="Monthly revenue" value={money(s.mrr)} sub="active × monthly price" href="/owner/money" accent />
        <Stat label="New this week" value={String(s.signupsWeek)} sub={`${s.signupsMonth} this month`} />
        <Stat label="Cancellations" value={String(s.cancelsMonth)} sub={s.churnPct == null ? "this month" : `${s.churnPct}% churn this month`} />
      </div>

      <section className="card space-y-3">
        <div className="flex items-center gap-2 font-semibold"><Icon name="flag" size={17} className={alerts.length ? "text-amber-600" : "text-[var(--accent-text)]"} />Needs you</div>
        {alerts.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">Nothing right now. Everything&apos;s on track.</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {alerts.map((a, i) => (
              <li key={i}>
                <Link href={a.href} className="flex items-center gap-3 py-2.5 group">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${a.tone === "red" ? "bg-red-500" : "bg-amber-500"}`} />
                  <span className="min-w-0 flex-1"><span className="block font-medium">{a.title}</span><span className="block text-xs text-[var(--muted)]">{a.detail}</span></span>
                  <Icon name="chevronRight" size={16} className="text-[var(--muted)] group-hover:text-[var(--text)]" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-3 md:grid-cols-2">
        <section className="card space-y-3">
          <div className="flex items-center justify-between"><h2 className="h2">Tonight&apos;s crew</h2><Link href="/owner/crew" className="text-sm font-semibold text-[var(--accent-text)]">Dispatch →</Link></div>
          <Progress label="To the curb" {...s.run.out} />
          <Progress label="Back up" {...s.run.in} />
        </section>
        <section className="card space-y-3">
          <div className="flex items-center justify-between"><h2 className="h2">Door knocking today</h2><Link href="/owner/knocking" className="text-sm font-semibold text-[var(--accent-text)]">Pins map →</Link></div>
          <div className="grid grid-cols-2 gap-2">
            <div className="stat-tile p-3"><div className="text-2xl font-bold num">{s.doorsToday}</div><div className="text-xs text-[var(--muted)]">doors knocked</div></div>
            <div className="stat-tile p-3"><div className="text-2xl font-bold num">{s.signupsToday}</div><div className="text-xs text-[var(--muted)]">signed up</div></div>
          </div>
        </section>
      </div>

      <section className="card space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="h2">Last 6 months</h2>
          <div className="flex items-center gap-4 text-xs text-[var(--muted)]">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />Signups</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[var(--border-strong)]" />Cancels</span>
          </div>
        </div>
        <div className="grid grid-cols-6 gap-2 sm:gap-4" role="img" aria-label={s.months.map((m) => `${m.m}: ${money(m.revenue)} revenue, ${m.signups} signups, ${m.cancels} cancels`).join("; ")}>
          {s.months.map((m) => (
            <div key={m.m} className="flex flex-col items-center gap-1.5">
              <div className="text-[0.7rem] sm:text-xs font-semibold num">{money(m.revenue).replace(".00", "")}</div>
              <div className="relative h-28 w-full max-w-14 rounded-lg bg-[var(--surface-2)] overflow-hidden">
                <span className="absolute inset-x-0 bottom-0 bg-[var(--accent-soft)]" style={{ height: `${(m.revenue / maxRev) * 100}%` }} />
                <div className="absolute inset-x-1.5 bottom-0 flex items-end justify-center gap-1 h-full">
                  <span className="w-1/2 max-w-3 rounded-t bg-[var(--accent)]" style={{ height: `${(m.signups / maxSign) * 70}%` }} title={`${m.signups} signups`} />
                  <span className="w-1/2 max-w-3 rounded-t bg-[var(--border-strong)]" style={{ height: `${(m.cancels / maxSign) * 70}%` }} title={`${m.cancels} cancels`} />
                </div>
              </div>
              <div className="text-xs text-[var(--muted)]">{m.m}</div>
              <div className="text-[0.7rem] text-[var(--muted)] num">+{m.signups}{m.cancels ? ` / −${m.cancels}` : ""}</div>
            </div>
          ))}
        </div>
        <p className="text-xs text-[var(--muted)]">Top number and shaded area: revenue that month (customers active × price). Bars: new signups and cancellations.</p>
      </section>
    </div>
  );
}

function Stat({ label, value, sub, href, accent }: { label: string; value: string; sub: string; href?: string; accent?: boolean }) {
  const body = (
    <>
      <div className="text-xs font-medium text-[var(--muted)]">{label}</div>
      <div className={`mt-1 text-2xl sm:text-3xl font-bold num ${accent ? "text-[var(--accent-text)]" : ""}`}>{value}</div>
      <div className="mt-0.5 text-xs text-[var(--muted)]">{sub}</div>
    </>
  );
  return href ? <Link href={href} className="card block hover:border-[var(--border-strong)] transition-colors">{body}</Link> : <div className="card">{body}</div>;
}

function Progress({ label, done, total }: { label: string; done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div>
      <div className="flex justify-between text-sm"><span className="font-medium">{label}</span><span className="num text-[var(--muted)]">{total ? `${done}/${total} · ${pct}%` : "No stops"}</span></div>
      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-[var(--border)]"><span className="block h-full rounded-full bg-[var(--accent)] transition-all" style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
