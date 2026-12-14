import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { ownerSettings } from "@/lib/owner";
import { cents, money, todayISO } from "@/lib/util";
import Avatar from "@/components/Avatar";
import FinanceHeader from "@/components/FinanceHeader";
import { activeCount, costsFor } from "@/lib/finance";

export const metadata = { title: "Financial status" };
export const dynamic = "force-dynamic";

/** The month's money: revenue minus payouts, and each owner's share. */
export default async function Money({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const me = await requireOwner();
  const sql = await db();
  const st = await ownerSettings();
  const today = todayISO();
  const { m } = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(m || "") ? m! : today.slice(0, 7);
  const from = `${month}-01`;
  const [y, mo] = month.split("-").map(Number);
  const to = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  const label = new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const prev = new Date(Date.UTC(y, mo - 2, 15)).toISOString().slice(0, 7);
  const next = new Date(Date.UTC(y, mo, 15)).toISOString().slice(0, 7);

  const [r] = await sql<{ active: number; collected: number; expected: number; paid_n: number }[]>`
    select
      (select count(*)::int from clients where coalesce(start_date, created_at::date) <= ${to} and (ended_on is null or ended_on >= ${from}) and status <> 'paused') as active,
      (select coalesce(sum(coalesce(monthly_price, ${st.monthly_price})),0)::float from clients where coalesce(start_date, created_at::date) <= ${to} and (ended_on is null or ended_on >= ${from}) and status <> 'paused') as expected,
      (select count(distinct client_id)::int from payments where for_month = ${month} and client_id is not null) as paid_n,
      (select coalesce(sum(amount),0)::float from payments where paid_on between ${from} and ${to}) as collected`;
  const cost = await costsFor(from, to);
  const owners = await sql<{ id: number; name: string; avatar: string | null; equity_pct: number | null }[]>`select id, name, avatar, equity_pct from users where role = 'owner' and active order by id`;
  // The headline is money that actually came in. What customers owe for the month sits beside it.
  const revenue = r.collected;
  const gap = Math.max(0, Math.round((r.expected - r.collected) * 100) / 100);
  // Customers and the last 6 months.
  const [c] = await sql<{ active: number; started: number; cancelled: number }[]>`select
      (select count(*)::int from clients where status = 'active') as active,
      (select count(*)::int from clients where coalesce(start_date, created_at::date) between ${from} and ${to}) as started,
      (select count(*)::int from clients where ended_on between ${from} and ${to}) as cancelled`;
  const months = Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(y, mo - 6 + i, 15)).toISOString().slice(0, 7));
  const trend = await Promise.all(months.map(async (mm) => {
    const [yy, mn] = mm.split("-").map(Number);
    const f = `${mm}-01`, t = new Date(Date.UTC(yy, mn, 0)).toISOString().slice(0, 10);
    const x = { active: await activeCount(f, t), out: (await costsFor(f, t)).total };
    const rev = x.active * st.monthly_price;
    return { mm, label: new Date(Date.UTC(yy, mn - 1, 15)).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }), active: x.active, rev, out: x.out, left: rev - x.out };
  }));
  const top = Math.max(1, ...trend.map((t) => t.rev));
  const profit = revenue - cost.total;
  const set = owners.filter((o) => o.equity_pct != null);
  const pct = (o: (typeof owners)[number]) => (set.length ? Number(o.equity_pct ?? 0) : 100 / Math.max(1, owners.length));

  return (
    <div className="space-y-5 max-w-3xl">
      <FinanceHeader tab="overview" title="Financial status" sub="What came in, what went out, and your share." month={month} label={label} prev={prev} next={next} />

      <div className="card space-y-1">
        <Line l={`Collected from customers · ${r.paid_n} of ${r.active} paid`} v={money(revenue)} />
        <Line l="Can crew pay" v={`− ${money(cost.crew)}`} muted />
        <Line l="Door knocker pay" v={`− ${money(cost.royalties)}`} muted />
        {cost.owners > 0 && <Line l="Owner pay (crew / knocking work)" v={`− ${money(cost.owners)}`} muted />}
        <Line l="Expenses (gas, bags, flyers…)" v={`− ${money(cost.expenses)}`} muted />
        <div className="border-t border-[var(--border)] my-2" />
        <Line l="Left over" v={money(profit)} big />
        <p className="text-xs text-[var(--muted)] pt-1">
          Active customers owe {money(r.expected)} for the month.{" "}
          {gap > 0 ? <><Link href="/owner/payments" className="font-semibold text-[var(--accent-text)]">{money(gap)} not collected yet</Link>, so Left over will rise as they pay.</> : "All of it is in."}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="stat-tile px-3 py-2.5"><div className="text-2xl font-bold num">{c.active}</div><div className="text-xs text-[var(--muted)]">active customers now</div></div>
        <div className="stat-tile px-3 py-2.5"><div className="text-2xl font-bold num text-[var(--accent-text)]">+{c.started}</div><div className="text-xs text-[var(--muted)]">signed up in {label.split(" ")[0]}</div></div>
        <div className="stat-tile px-3 py-2.5"><div className={`text-2xl font-bold num ${c.cancelled ? "text-red-600" : ""}`}>{c.cancelled}</div><div className="text-xs text-[var(--muted)]">cancelled in {label.split(" ")[0]}</div></div>
      </div>

      <section className="card space-y-3">
        <div className="flex items-baseline justify-between gap-2"><h2 className="h2">Last 6 months</h2><span className="text-xs text-[var(--muted)]">bar = revenue · dark part = costs</span></div>
        <ul className="space-y-2">
          {trend.map((t) => (
            <li key={t.mm} className="grid grid-cols-[2.5rem_1fr_auto] items-center gap-3 text-sm">
              <span className="font-semibold">{t.label}</span>
              <span className="relative h-3 overflow-hidden rounded-full bg-[var(--border)]">
                <span className="absolute inset-y-0 left-0 rounded-full bg-[color-mix(in_srgb,var(--accent)_45%,var(--surface))]" style={{ width: `${(t.rev / top) * 100}%` }} />
                <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent)]" style={{ width: `${(Math.min(t.out, t.rev) / top) * 100}%` }} />
              </span>
              <span className="num text-right text-xs"><b className="text-sm">{money(t.left)}</b> left · {t.active} cust.</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-[var(--muted)]">These six bars are an estimate: active customers that month × {money(st.monthly_price)}. The numbers at the top are money actually collected. Costs are pay marked paid on Payouts plus expenses on the Costs page.</p>
      </section>

      <section className="space-y-3">
        <h2 className="h2">Your share</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {/* Ownership is private: each owner only sees their own share. */}
          {owners.filter((o) => o.id === me.id).map((o) => (
            <div key={o.id} className="card flex items-center gap-3">
              <Avatar name={o.name} src={o.avatar} className="h-12 w-12 bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold" />
              <div className="flex-1 min-w-0"><div className="font-semibold">{o.name}</div><div className="text-sm text-[var(--muted)]">{Math.round(pct(o) * 10) / 10}% owner</div></div>
              <div className="text-2xl font-bold num text-[var(--accent-text)]">{money(cents((profit * pct(o)) / 100))}</div>
            </div>
          ))}
        </div>
        <p className="text-xs text-[var(--muted)]">Door knockers (like Grant) earn royalties only, not a share of the business.</p>
      </section>
    </div>
  );
}

function Line({ l, v, muted, big }: { l: string; v: string; muted?: boolean; big?: boolean }) {
  return <div className={`flex items-baseline justify-between gap-3 ${big ? "text-lg font-bold" : "text-sm"} ${muted ? "text-[var(--text-2)]" : ""}`}><span>{l}</span><span className={`num ${big ? "text-2xl text-[var(--accent-text)]" : "font-semibold"}`}>{v}</span></div>;
}
