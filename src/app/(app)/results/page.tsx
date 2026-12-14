import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { payroll } from "@/lib/pay";
import { LEAD_STATUS, TZ, addDays, money, startOfMonth, startOfWeek, todayISO } from "@/lib/util";

const PERIODS = { week: "This week", month: "This month", d30: "Last 30 days", all: "All time" } as const;

export const metadata = { title: "Results" };

export default async function Results({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  await requireOwner();
  const sp = await searchParams;
  const p = (sp.p && sp.p in PERIODS ? sp.p : "month") as keyof typeof PERIODS;
  const today = todayISO();
  const from = p === "week" ? startOfWeek(today) : p === "month" ? startOfMonth(today) : p === "d30" ? addDays(today, -29) : "2000-01-01";
  const sql = await db();

  const byStatus = await sql<{ status: string; n: number }[]>`
    select status, count(*)::int as n from leads where (created_at at time zone ${TZ})::date between ${from} and ${today} group by status`;
  const total = byStatus.reduce((a, r) => a + r.n, 0);
  const count = (s: string) => byStatus.find((r) => r.status === s)?.n || 0;
  const answered = total - count("not_home");
  const perDay = await sql<{ day: string; n: number; c: number }[]>`
    select d::date::text as day,
      (select count(*)::int from leads where (created_at at time zone ${TZ})::date = d::date) as n,
      (select count(*)::int from leads where status='client' and (created_at at time zone ${TZ})::date = d::date) as c
    from generate_series(${addDays(today, -13)}::date, ${today}::date, interval '1 day') d order by d`;
  const maxDay = Math.max(1, ...perDay.map((d) => d.n));
  const byPerson = await sql<{ name: string; n: number; c: number }[]>`
    select coalesce(u.name, 'Unknown') as name, count(*)::int as n, count(*) filter (where l.status='client')::int as c
    from leads l left join users u on u.id = l.knocked_by
    where (l.created_at at time zone ${TZ})::date between ${from} and ${today}
    group by u.name order by n desc`;
  const [pending] = await sql<{ n: number }[]>`select count(*)::int as n from leads where status='come_back'`;

  const [cl] = await sql<{ active: number; monthly: number; cans: number; paused: number }[]>`
    select count(*) filter (where status='active')::int as active,
      coalesce(sum(monthly_price) filter (where status='active'), 0)::float as monthly,
      coalesce(sum(cans) filter (where status='active'), 0)::int as cans,
      count(*) filter (where status='paused')::int as paused
    from clients`;
  const [pay] = await sql<{ amt: number; n: number }[]>`
    select coalesce(sum(amount), 0)::float as amt, count(*)::int as n from payments where paid_on between ${from} and ${today}`;
  const [out] = await sql<{ amt: number }[]>`select coalesce(sum(amount), 0)::float as amt from payouts where paid_on between ${from} and ${today}`;
  const team = await payroll(from, today);
  const labor = team.reduce((a, t) => a + t.earned, 0);
  const unpaid = await sql<{ id: number; name: string; monthly_price: number; last: string | null }[]>`
    select c.id, c.name, c.monthly_price, (select max(paid_on)::text from payments where client_id=c.id) as last
    from clients c where c.status='active' and c.start_date <= ${addDays(today, -7)}
      and not exists (select 1 from payments p where p.client_id=c.id and p.paid_on > ${addDays(today, -30)})
    order by c.name`;
  const byZone = await sql<{ name: string; color: string; n: number; monthly: number }[]>`
    select coalesce(z.name, 'No zone') as name, coalesce(z.color, '#9ca3af') as color, count(*)::int as n, coalesce(sum(c.monthly_price),0)::float as monthly
    from clients c left join zones z on z.id = c.zone_id where c.status='active' group by z.name, z.color order by monthly desc`;
  const maxZone = Math.max(1, ...byZone.map((z) => z.monthly));

  return (
    <div className="space-y-4">
      <h1 className="h1">Results</h1>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {Object.entries(PERIODS).map(([k, label]) => (
          <Link key={k} href={`/results?p=${k}`} className={`pill py-1.5 px-3 text-sm whitespace-nowrap ${p === k ? "bg-green-700 text-white" : "bg-white border"}`}>{label}</Link>
        ))}
      </div>

      <section className="space-y-3">
        <h2 className="h2">Door knocking</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Tile label="Doors knocked" value={String(total)} />
          <Tile label="Talked to someone" value={String(answered)} />
          <Tile label="New customers" value={String(count("client"))} accent />
          <Tile label="Close rate" value={answered ? `${Math.round((count("client") / answered) * 100)}%` : "—"} sub="of people who answered" />
        </div>
        <div className="card space-y-2">
          <div className="font-semibold">What people said</div>
          {Object.entries(LEAD_STATUS).map(([k, s]) => {
            const n = count(k);
            return (
              <div key={k} className="flex items-center gap-2 text-sm">
                <span className="w-28 shrink-0">{s.label}</span>
                <div className="flex-1 h-5 bg-gray-100 rounded">
                  <div className="h-5 rounded-r" style={{ width: `${total ? (n / total) * 100 : 0}%`, background: s.color, minWidth: n ? 4 : 0 }} title={`${s.label}: ${n}`} />
                </div>
                <span className="w-16 text-right tabular-nums">{n} {total ? <span className="muted">({Math.round((n / total) * 100)}%)</span> : null}</span>
              </div>
            );
          })}
          <p className="muted pt-1">{pending.n} come-backs waiting overall.</p>
        </div>
        <div className="card">
          <div className="font-semibold">Knocks per day (last 14 days)</div>
          <div className="flex items-end gap-[2px] h-32 mt-3 border-b border-gray-300">
            {perDay.map((d) => (
              <div key={d.day} className="flex-1 h-full flex flex-col justify-end group relative" title={`${d.day}: ${d.n} knocks, ${d.c} new customers`}>
                {d.n > 0 && <div className="text-xs text-center text-gray-600 tabular-nums">{d.n}</div>}
                <div className="bg-green-700 rounded-t" style={{ height: `${(d.n / maxDay) * 85}%` }} />
              </div>
            ))}
          </div>
          <div className="flex gap-[2px] mt-1">
            {perDay.map((d, i) => (
              <div key={d.day} className="flex-1 text-xs text-center text-gray-500">{i % 2 === 1 ? Number(d.day.slice(8)) : ""}</div>
            ))}
          </div>
        </div>
        {byPerson.length > 0 && (
          <div className="card">
            <div className="font-semibold mb-2">Leaderboard</div>
            <table className="w-full text-sm">
              <thead><tr className="text-left muted"><th className="font-normal">Who</th><th className="font-normal text-right">Knocks</th><th className="font-normal text-right">Customers</th><th className="font-normal text-right">Rate</th></tr></thead>
              <tbody>
                {byPerson.map((r) => (
                  <tr key={r.name} className="border-t"><td className="py-2">{r.name}</td><td className="text-right tabular-nums">{r.n}</td><td className="text-right tabular-nums">{r.c}</td><td className="text-right tabular-nums">{r.n ? Math.round((r.c / r.n) * 100) : 0}%</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="h2">Money</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Tile label="Active customers" value={String(cl.active)} sub={`${cl.cans} cans${cl.paused ? ` • ${cl.paused} paused` : ""}`} />
          <Tile label="Monthly revenue" value={money(cl.monthly)} sub={`≈ ${money(cl.monthly * 12)}/year`} accent />
          <Tile label={`Collected (${PERIODS[p].toLowerCase()})`} value={money(pay.amt)} sub={`${pay.n} payments`} />
          <Tile label="Avg price" value={cl.active ? money(cl.monthly / cl.active) : "—"} sub="per customer per month" />
        </div>
        <div className="card">
          <div className="font-semibold mb-2">{PERIODS[p]}</div>
          <Row label="Money collected" value={money(pay.amt)} />
          <Row label="Team pay earned" value={`− ${money(labor)}`} />
          <Row label="Profit (collected − team pay)" value={money(pay.amt - labor)} bold />
          <Row label="Team pay already sent" value={money(out.amt)} muted />
          <ul className="mt-3 space-y-1">
            {team.filter((t) => t.pay_type !== "none").map((t) => (
              <li key={t.user_id} className="flex justify-between text-sm">
                <span>{t.name} <span className="muted">({t.pay_type === "hourly" ? `${t.hours} hrs` : t.pay_type === "per_can" ? `${t.houses} houses` : "zone rate"})</span></span>
                <span className="tabular-nums">{money(t.earned)}</span>
              </li>
            ))}
          </ul>
        </div>
        {byZone.length > 0 && (
          <div className="card space-y-2">
            <div className="font-semibold">Weekly revenue by zone</div>
            {byZone.map((z) => (
              <div key={z.name} className="flex items-center gap-2 text-sm">
                <span className="w-28 shrink-0 truncate">{z.name}</span>
                <div className="flex-1 h-5 bg-gray-100 rounded">
                  <div className="h-5 rounded-r" style={{ width: `${(z.monthly / maxZone) * 100}%`, background: z.color }} title={`${z.name}: ${money(z.monthly)}/mo, ${z.n} customers`} />
                </div>
                <span className="w-24 text-right tabular-nums">{money(z.monthly)} <span className="muted">({z.n})</span></span>
              </div>
            ))}
          </div>
        )}
        <div className="card">
          <div className="font-semibold">Haven&apos;t paid in 30 days ({unpaid.length})</div>
          {unpaid.length === 0 ? <p className="muted mt-1">Everyone&apos;s paid up.</p> : (
            <ul className="divide-y mt-2">
              {unpaid.map((u) => (
                <li key={u.id}><Link href={`/clients/${u.id}`} className="flex justify-between py-2 text-sm"><span>{u.name}</span><span className="muted">{u.last ? `last paid ${u.last}` : "never paid"}</span></Link></li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

function Tile({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: boolean }) {
  return (
    <div className="card p-3">
      <div className="muted">{label}</div>
      <div className={`text-2xl font-bold tabular-nums ${accent ? "text-green-700" : ""}`}>{value}</div>
      {sub && <div className="text-xs text-gray-500">{sub}</div>}
    </div>
  );
}

function Row({ label, value, bold, muted }: { label: string; value: string; bold?: boolean; muted?: boolean }) {
  return (
    <div className={`flex justify-between py-1.5 border-t first:border-t-0 ${bold ? "font-bold" : ""} ${muted ? "text-gray-500" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
