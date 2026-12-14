import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { EXPENSE_CATEGORIES, costsFor, lastSix, monthOf } from "@/lib/finance";
import { money, todayISO } from "@/lib/util";
import FinanceHeader from "@/components/FinanceHeader";
import ExpenseForm from "./ExpenseForm";
import ExpenseRow from "./ExpenseRow";

export const metadata = { title: "Costs" };
export const dynamic = "force-dynamic";

const PARTS = [
  { k: "crew", label: "Can crew pay", color: "var(--accent)" },
  { k: "royalties", label: "Door knocker pay", color: "#f59e0b" },
  { k: "owners", label: "Owner pay", color: "#0ea5e9" },
  { k: "expenses", label: "Expenses", color: "#64748b" },
] as const;

/** Every cost for a month: pay marked paid on Payouts, plus expenses entered here. */
export default async function Costs({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  await requireOwner();
  const sql = await db();
  const M = monthOf((await searchParams).m);
  const c = await costsFor(M.from, M.to);
  const paid = await sql<{ id: number; name: string | null; role: string | null; kind: string; amount: number; day: string; note: string | null }[]>`
    select p.id, u.name, u.role, p.kind, p.amount::float as amount, to_char(p.paid_on, 'Mon FMDD') as day, p.note
    from payouts p left join users u on u.id = p.user_id where p.paid_on between ${M.from} and ${M.to} order by p.paid_on desc, p.id desc`;
  const expenses = await sql<{ id: number; name: string; amount: number; spent_on: string; category: string | null; note: string | null; day: string }[]>`
    select id, name, amount::float as amount, to_char(spent_on, 'YYYY-MM-DD') as spent_on, category, note, to_char(spent_on, 'Mon FMDD') as day
    from expenses where spent_on between ${M.from} and ${M.to} order by spent_on desc, id desc`;
  const byCat = await sql<{ category: string; total: number }[]>`select coalesce(category, 'Other') as category, sum(amount)::float as total
    from expenses where spent_on between ${M.from} and ${M.to} group by 1 order by 2 desc`;
  const trend = await Promise.all(lastSix(M.y, M.mo).map(async (mm) => { const x = monthOf(mm); return { mm, label: x.short, ...(await costsFor(x.from, x.to)) }; }));
  const top = Math.max(1, ...trend.map((t) => t.total));
  const today = todayISO();
  const defaultDate = today >= M.from && today <= M.to ? today : M.from;
  const kindLabel = (p: (typeof paid)[number]) => (p.role === "owner" ? "Owner pay" : p.kind === "royalty" ? "Door knocker pay" : "Can crew pay");

  return (
    <div className="space-y-5 max-w-3xl">
      <FinanceHeader tab="costs" title="Costs" sub="Everything that went out this month." month={M.month} label={M.label} prev={M.prev} next={M.next} />

      <div className="card space-y-2">
        {PARTS.map((p) => (
          <div key={p.k} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: p.color }} />{p.label}</span>
            <span className="num font-semibold">{money(c[p.k])}</span>
          </div>
        ))}
        <div className="border-t border-[var(--border)] my-1" />
        <div className="flex items-baseline justify-between text-lg font-bold"><span>Total costs</span><span className="num text-2xl text-red-600">{money(c.total)}</span></div>
      </div>

      <section className="card space-y-3">
        <h2 className="h2">Add an expense</h2>
        <ExpenseForm categories={EXPENSE_CATEGORIES} defaultDate={defaultDate} />
      </section>

      <section className="card">
        <div className="flex items-baseline justify-between gap-2"><h2 className="h2">Expenses in {M.short}</h2><span className="num font-semibold">{money(c.expenses)}</span></div>
        {byCat.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{byCat.map((b) => <span key={b.category} className="rounded-full bg-[var(--surface-2)] px-2.5 py-1 text-xs font-semibold">{b.category} <span className="num text-[var(--muted)]">{money(b.total)}</span></span>)}</div>}
        {expenses.length === 0 ? <p className="muted mt-2">No expenses entered for {M.short} yet.</p> : (
          <ul className="divide-y divide-[var(--border)] mt-1">{expenses.map((e) => <ExpenseRow key={e.id} e={e} categories={EXPENSE_CATEGORIES} />)}</ul>
        )}
      </section>

      <section className="card">
        <div className="flex items-baseline justify-between gap-2"><h2 className="h2">Pay marked paid in {M.short}</h2><span className="num font-semibold">{money(c.crew + c.royalties + c.owners)}</span></div>
        {paid.length === 0 ? <p className="muted mt-2">Nothing marked paid on Payouts this month.</p> : (
          <ul className="divide-y divide-[var(--border)] mt-1">
            {paid.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="w-14 shrink-0 text-xs text-[var(--muted)]">{p.day}</span>
                <span className="min-w-0 flex-1"><span className="font-semibold">{p.name ?? "Former employee"}</span><span className="ml-2 text-xs text-[var(--muted)]">{kindLabel(p)}</span></span>
                <span className="num font-semibold">{money(p.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card space-y-3">
        <h2 className="h2">Last 6 months</h2>
        <ul className="space-y-2">
          {trend.map((t) => (
            <li key={t.mm} className="grid grid-cols-[2.5rem_1fr_5.5rem] items-center gap-3 text-sm">
              <span className="font-semibold">{t.label}</span>
              <span className="flex h-3 overflow-hidden rounded-full bg-[var(--border)]">
                {PARTS.map((p) => <span key={p.k} style={{ width: `${(t[p.k] / top) * 100}%`, background: p.color }} title={`${p.label}: ${money(t[p.k])}`} />)}
              </span>
              <span className="num text-right font-semibold">{money(t.total)}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3 text-xs text-[var(--muted)]">{PARTS.map((p) => <span key={p.k} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />{p.label}</span>)}</div>
      </section>
    </div>
  );
}
