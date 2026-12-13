import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { ownerSettings } from "@/lib/owner";
import { money, todayISO } from "@/lib/util";
import Avatar from "@/components/Avatar";

export const dynamic = "force-dynamic";

/** The month's money: revenue minus payouts, and each owner's share. */
export default async function Money({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  await requireOwner();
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

  const [r] = await sql<{ active: number; collected: number; royalties: number; pay: number }[]>`
    select
      (select count(*)::int from clients where coalesce(start_date, created_at::date) <= ${to} and (ended_on is null or ended_on >= ${from}) and status <> 'paused') as active,
      (select coalesce(sum(amount),0)::float from payments where paid_on between ${from} and ${to}) as collected,
      (select coalesce(sum(amount),0)::float from payouts where kind = 'royalty' and paid_on between ${from} and ${to}) as royalties,
      (select coalesce(sum(amount),0)::float from payouts where kind <> 'royalty' and paid_on between ${from} and ${to}) as pay`;
  const owners = await sql<{ id: number; name: string; avatar: string | null; equity_pct: number | null }[]>`select id, name, avatar, equity_pct from users where role = 'owner' and active order by id`;
  const revenue = r.active * st.monthly_price;
  const payouts = r.royalties + r.pay;
  const profit = revenue - payouts;
  const set = owners.filter((o) => o.equity_pct != null);
  const pct = (o: (typeof owners)[number]) => (set.length ? Number(o.equity_pct ?? 0) : 100 / Math.max(1, owners.length));

  return (
    <div className="space-y-5 max-w-3xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="h1">Money</h1><p className="muted">What came in, what went out, and each owner&apos;s share.</p></div>
        <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] p-1">
          <a href={`?m=${prev}`} className="px-2.5 py-1 rounded-lg hover:bg-[var(--surface-2)]" aria-label="Previous month">‹</a>
          <span className="px-2 text-sm font-semibold">{label}</span>
          <a href={`?m=${next}`} className="px-2.5 py-1 rounded-lg hover:bg-[var(--surface-2)]" aria-label="Next month">›</a>
        </div>
      </div>

      <div className="card space-y-1">
        <Line l={`Revenue · ${r.active} customers × ${money(st.monthly_price)}`} v={money(revenue)} />
        <Line l="Door knocker royalties paid" v={`− ${money(r.royalties)}`} muted />
        <Line l="Can crew pay paid" v={`− ${money(r.pay)}`} muted />
        <div className="border-t border-[var(--border)] my-2" />
        <Line l="Left over" v={money(profit)} big />
        <p className="text-xs text-[var(--muted)] pt-1">Payments you recorded from customers this month: {money(r.collected)}. Revenue above is what active customers owe for the month.</p>
      </div>

      <section className="space-y-3">
        <h2 className="h2">Owner split</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {owners.map((o) => (
            <div key={o.id} className="card flex items-center gap-3">
              <Avatar name={o.name} src={o.avatar} className="h-12 w-12 bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold" />
              <div className="flex-1 min-w-0"><div className="font-semibold">{o.name}</div><div className="text-sm text-[var(--muted)]">{Math.round(pct(o) * 10) / 10}% owner</div></div>
              <div className="text-2xl font-bold num text-[var(--accent-text)]">{money((profit * pct(o)) / 100)}</div>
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
