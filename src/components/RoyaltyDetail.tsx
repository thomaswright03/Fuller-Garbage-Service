import { db } from "@/lib/db";
import { royaltiesFor } from "@/lib/knocking";
import { PAYOUT_DAY, money, nextPayoutDate, prettyDate, todayISO } from "@/lib/util";
import Icon from "@/components/Icon";
import Avatar from "@/components/Avatar";
import { CardTitle } from "@/components/ProfileHeader";
import PayoutHandleForm from "@/components/PayoutHandleForm";

type Person = { id: number; name: string; royalty_monthly: number; payout_method: string | null; payout_handle: string | null };

/** Royalties for one person: what they earn per customer, who they signed, payouts, and how they get paid. */
export default async function RoyaltyDetail({ userId, self }: { userId: number; self: boolean }) {
  const sql = await db();
  const [who] = await sql<Person[]>`select id, name, royalty_monthly, payout_method, payout_handle from users where id = ${userId}`;
  const r = await royaltiesFor(who.id, who.royalty_monthly);
  const payouts = await sql<{ id: number; amount: number; paid_on: string; note: string | null }[]>`
    select id, amount, paid_on::text, note from payouts where user_id = ${who.id} and kind = 'royalty' order by paid_on desc, id desc limit 20`;
  const days = Math.max(0, Math.round((new Date(nextPayoutDate() + "T12:00:00").getTime() - new Date(todayISO() + "T12:00:00").getTime()) / 86400000));
  // Owed now and when it lands.
  const schedule = (
    <div className="card hero-card relative overflow-hidden">
      <div className="absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10" aria-hidden />
      <div className="absolute -right-2 bottom-[-3.5rem] h-28 w-28 rounded-full bg-white/5" aria-hidden />
      <div className="relative">
        <div className="text-sm font-medium text-white/80">{self ? "Owed to you" : "Owed to them"}</div>
        <div className="mt-1 text-4xl sm:text-5xl font-bold tracking-tight num">{money(r.owed)}</div>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 font-medium"><Icon name="calendar" size={14} />Next payout {prettyDate(nextPayoutDate())}</span>
          <span className="text-white/75">{days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}</span>
        </div>
        <p className="mt-3 text-xs text-white/70">Door knockers are paid on the {PAYOUT_DAY}th of every month.</p>
      </div>
    </div>
  );
  // Active customers × royalty per customer = what they earn each month.
  const tile = (value: React.ReactNode, label: string, icon: string, strong = false) => (
    <div className={`stat-tile min-w-0 px-2 py-3 sm:px-4 sm:py-4 text-center ${strong ? "!bg-[var(--accent-soft)] !border-transparent" : ""}`}>
      <Icon name={icon} size={16} className={`mx-auto ${strong ? "text-[var(--accent-text)]" : "text-[var(--muted)]"}`} />
      <div className={`mt-1 text-xl sm:text-3xl font-bold num ${strong ? "text-[var(--accent-text)]" : ""}`}>{value}</div>
      <div className="text-[11px] sm:text-xs text-[var(--muted)] leading-tight">{label}</div>
    </div>
  );
  const op = (c: string) => <div className="self-center text-lg sm:text-2xl text-[var(--muted)] font-light" aria-hidden>{c}</div>;
  const royaltyCard = (
    <div className="card space-y-3">
      <CardTitle icon="dollar">Monthly royalty</CardTitle>
      <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] gap-1.5 sm:gap-3">
        {tile(r.active, "active customers", "users")}
        {op("×")}
        {tile(money(who.royalty_monthly), "per customer", "user")}
        {op("=")}
        {tile(money(r.monthly), "per month", "sparkle", true)}
      </div>
      <p className="sr-only">{r.active} active customers times {money(who.royalty_monthly)} equals {money(r.monthly)} per month.</p>
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3 py-2"><span className="text-xs text-[var(--muted)]">Earned all time</span><span className="font-semibold num">{money(r.earned)}</span></div>
        <div className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3 py-2"><span className="text-xs text-[var(--muted)]">Paid out</span><span className="font-semibold num">{money(r.paid)}</span></div>
      </div>
    </div>
  );
  const cancelled = r.clients.filter((c) => c.status === "cancelled").length;
  const customersCard = (
    <details className="card group" open={r.clients.length <= 5}>
      <summary className="cursor-pointer">
        <CardTitle icon="customers" right={<span className="flex items-center gap-2 text-xs text-[var(--muted)]"><span className="pill bg-[var(--accent-soft)] text-[var(--accent-text)] text-[11px] py-0.5">{r.active} active</span>{cancelled ? <span className="pill bg-red-100 text-red-800 text-[11px] py-0.5">{cancelled} canceled</span> : null}</span>}>Customers {self ? "I" : "they"} signed</CardTitle>
      </summary>
      {r.clients.length === 0 && <p className="muted mt-3">None yet. Signups show up here.</p>}
      <ul className="mt-3 space-y-1.5">
        {r.clients.map((c) => {
          const gone = c.status === "cancelled";
          return (
            <li key={c.id} className={`flex items-center gap-3 rounded-xl px-2.5 py-2 ${gone ? "" : "hover:bg-[var(--surface-2)]"}`}>
              <Avatar name={c.name} className={`h-9 w-9 text-xs font-semibold ${gone ? "bg-[var(--surface-2)] text-[var(--muted)]" : "bg-[var(--accent-soft)] text-[var(--accent-text)]"}`} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`font-medium truncate ${gone ? "line-through text-[var(--muted)]" : ""}`}>{c.name}</span>
                  {gone && <span className="pill shrink-0 bg-red-100 text-red-800 text-[11px] py-0.5">Customer canceled</span>}
                </div>
                <div className={`text-xs text-[var(--muted)] truncate ${gone ? "line-through" : ""}`}>{c.address} · since {prettyDate(c.start_date)}{gone && c.ended_on ? ` · ended ${prettyDate(c.ended_on)}` : c.status === "paused" ? " · paused" : ""}</div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-semibold num">{money(c.earned)}</div>
                <div className="text-xs text-[var(--muted)]">{c.months} mo</div>
              </div>
            </li>
          );
        })}
      </ul>
    </details>
  );
  const payoutsCard = (
    <div className="card">
      <CardTitle icon="clock">Payout history</CardTitle>
      {payouts.length === 0 ? <p className="mt-3 rounded-xl border border-dashed border-[var(--border-strong)] py-5 text-center text-sm text-[var(--muted)]">No payouts yet. The next one lands {prettyDate(nextPayoutDate())}.</p> : (
        <ul className="mt-3 space-y-1.5">
          {payouts.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-xl px-2.5 py-2">
              <span className="grid place-items-center h-8 w-8 shrink-0 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]"><Icon name="check" size={15} /></span>
              <span className="flex-1 min-w-0 truncate text-sm">{prettyDate(p.paid_on)}{p.note ? <span className="text-[var(--muted)]"> · {p.note}</span> : null}</span>
              <span className="font-semibold num">{money(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <>
      {schedule}
      {royaltyCard}
      {customersCard}
      {payoutsCard}
      {self ? <PayoutHandleForm method={who.payout_method} handle={who.payout_handle} /> : (
        <p className="card flex items-center gap-2 text-sm"><Icon name="sparkle" size={16} className="text-[var(--muted)]" /><span className="text-[var(--muted)]">Pay them on</span><span className="font-medium">{who.payout_method ? `${who.payout_method} ${who.payout_handle || ""}` : "not set yet"}</span></p>
      )}
    </>
  );
}
