import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { ownerSettings } from "@/lib/owner";
import { activeCount, lastSix, monthOf } from "@/lib/finance";
import { money } from "@/lib/util";
import FinanceHeader from "@/components/FinanceHeader";

export const metadata = { title: "Revenue" };
export const dynamic = "force-dynamic";

/** Revenue for a month: who's paying, who started, who cancelled. */
export default async function Revenue({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  await requireOwner();
  const sql = await db();
  const st = await ownerSettings();
  const M = monthOf((await searchParams).m);
  const customers = await sql<{ id: number; name: string; address: string; start: string | null; status: string; ended: string | null; is_new: boolean; is_cancel: boolean }[]>`
    select id, name, address, to_char(coalesce(start_date, created_at::date), 'Mon FMDD, YYYY') as start, status, to_char(ended_on, 'Mon FMDD') as ended,
      coalesce(start_date, created_at::date) between ${M.from} and ${M.to} as is_new,
      coalesce(ended_on between ${M.from} and ${M.to}, false) as is_cancel
    from clients
    where coalesce(start_date, created_at::date) <= ${M.to} and (ended_on is null or ended_on >= ${M.from}) and status <> 'paused'
    order by coalesce(start_date, created_at::date) desc, name`;
  const active = customers.length;
  const revenue = active * st.monthly_price;
  const [k] = await sql<{ started: number; cancelled: number }[]>`select
    (select count(*)::int from clients where coalesce(start_date, created_at::date) between ${M.from} and ${M.to}) as started,
    (select count(*)::int from clients where ended_on between ${M.from} and ${M.to}) as cancelled`;
  const trend = await Promise.all(lastSix(M.y, M.mo).map(async (mm) => { const x = monthOf(mm); const n = await activeCount(x.from, x.to); return { mm, label: x.short, n, rev: n * st.monthly_price }; }));
  const top = Math.max(1, ...trend.map((t) => t.rev));

  return (
    <div className="space-y-5 max-w-3xl">
      <FinanceHeader tab="revenue" title="Revenue" sub="What your customers bring in this month." month={M.month} label={M.label} prev={M.prev} next={M.next} />

      <div className="card text-center py-5">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Total revenue · {M.label}</div>
        <div className="mt-1 text-4xl sm:text-5xl font-bold num text-[var(--accent-text)]">{money(revenue)}</div>
        <div className="mt-1 text-sm text-[var(--muted)]">{active} customers × {money(st.monthly_price)}</div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="stat-tile px-3 py-2.5"><div className="text-2xl font-bold num">{active}</div><div className="text-xs text-[var(--muted)]">paying in {M.short}</div></div>
        <div className="stat-tile px-3 py-2.5"><div className="text-2xl font-bold num text-[var(--accent-text)]">+{k.started}</div><div className="text-xs text-[var(--muted)]">new in {M.short}</div></div>
        <div className="stat-tile px-3 py-2.5"><div className={`text-2xl font-bold num ${k.cancelled ? "text-red-600" : ""}`}>{k.cancelled}</div><div className="text-xs text-[var(--muted)]">cancelled in {M.short}</div></div>
      </div>

      <section className="card space-y-3">
        <h2 className="h2">Last 6 months</h2>
        <div className="flex h-40 items-end gap-2 sm:gap-4">
          {trend.map((t) => (
            <div key={t.mm} className="flex flex-1 flex-col items-center gap-1 h-full justify-end">
              <span className="num text-xs font-semibold">{money(t.rev).replace(".00", "")}</span>
              <span className={`w-full max-w-14 rounded-t-lg ${t.mm === M.month ? "bg-[var(--accent)]" : "bg-[color-mix(in_srgb,var(--accent)_40%,var(--surface))]"}`} style={{ height: `${Math.max(2, (t.rev / top) * 100)}%` }} />
              <span className="text-xs font-semibold">{t.label}</span>
              <span className="text-xs text-[var(--muted)]">{t.n} cust.</span>
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="flex items-baseline justify-between gap-2"><h2 className="h2">Revenue by customer</h2><span className="text-xs text-[var(--muted)]">{active} customers</span></div>
        {customers.length === 0 ? <p className="muted mt-2">No paying customers this month.</p> : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-[var(--muted)]"><th className="py-2 pr-3 font-semibold">Customer</th><th className="py-2 pr-3 font-semibold hidden sm:table-cell">Address</th><th className="py-2 pr-3 font-semibold">Started</th><th className="py-2 pr-3 font-semibold">Status</th><th className="py-2 text-right font-semibold">Amount</th></tr></thead>
              <tbody className="divide-y divide-[var(--border)]">
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2 pr-3"><a href={`/owner/customers/${c.id}`} className="font-semibold hover:underline">{c.name}</a><div className="text-xs text-[var(--muted)] sm:hidden">{c.address}</div></td>
                    <td className="py-2 pr-3 text-[var(--text-2)] hidden sm:table-cell">{c.address}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{c.start}</td>
                    <td className="py-2 pr-3">
                      {c.is_cancel ? <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-xs font-semibold text-red-600">Cancelled {c.ended}</span>
                        : c.is_new ? <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-text)]">New</span>
                        : <span className="rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-xs font-semibold capitalize text-[var(--muted)]">{c.status}</span>}
                    </td>
                    <td className="py-2 text-right num font-semibold">{money(st.monthly_price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
