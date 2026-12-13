import { db } from "@/lib/db";
import { royaltiesFor } from "@/lib/knocking";
import { PAYOUT_DAY, money, nextPayoutDate, prettyDate } from "@/lib/util";
import PayoutHandleForm from "@/components/PayoutHandleForm";

type Person = { id: number; name: string; royalty_monthly: number; payout_method: string | null; payout_handle: string | null };

/** Royalties for one person: what they earn per customer, who they signed, payouts, and how they get paid. */
export default async function RoyaltyDetail({ userId, self }: { userId: number; self: boolean }) {
  const sql = await db();
  const [who] = await sql<Person[]>`select id, name, royalty_monthly, payout_method, payout_handle from users where id = ${userId}`;
  const r = await royaltiesFor(who.id, who.royalty_monthly);
  const payouts = await sql<{ id: number; amount: number; paid_on: string; note: string | null }[]>`
    select id, amount, paid_on::text, note from payouts where user_id = ${who.id} and kind = 'royalty' order by paid_on desc, id desc limit 20`;
  // Active customers × royalty per customer = what they earn each month.
  const royaltyCard = (
    <div className="card">
      <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-start gap-1 sm:gap-4 text-center">
        <div className="min-w-0"><div className="text-xl sm:text-3xl font-bold num">{r.active}</div><div className="muted">active customers</div></div>
        <div className="text-xl sm:text-3xl text-[var(--muted)] font-light leading-tight" aria-hidden>×</div>
        <div className="min-w-0"><div className="text-xl sm:text-3xl font-bold num">{money(who.royalty_monthly)}</div><div className="muted">royalty per customer</div></div>
        <div className="text-xl sm:text-3xl text-[var(--muted)] font-light leading-tight" aria-hidden>=</div>
        <div className="min-w-0"><div className="text-xl sm:text-3xl font-bold num text-green-700">{money(r.monthly)}</div><div className="muted">per month</div></div>
      </div>
      <p className="sr-only">{r.active} active customers times {money(who.royalty_monthly)} equals {money(r.monthly)} per month.</p>
      <p className="muted text-center mt-3">{money(r.earned)} earned all time • {money(r.paid)} paid out</p>
    </div>
  );
  const cancelled = r.clients.filter((c) => c.status === "cancelled").length;
  const customersCard = (
    <details className="card" open={r.clients.length <= 5}>
      <summary className="cursor-pointer"><h2 className="h2">Customers {self ? "I" : "they"} signed <span className="muted font-normal">({r.active} active{cancelled ? ` · ${cancelled} canceled` : ""})</span></h2></summary>
      {r.clients.length === 0 && <p className="muted mt-1">None yet.</p>}
      <ul className="divide-y mt-1">
        {r.clients.map((c) => (
          <li key={c.id} className="flex justify-between py-2 gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`font-medium truncate ${c.status === "cancelled" ? "line-through text-[var(--muted)]" : ""}`}>{c.name}</span>
                {c.status === "cancelled" && <span className="pill shrink-0 bg-red-100 text-red-800 text-[11px] py-0.5">Customer canceled</span>}
              </div>
              <div className={`muted truncate ${c.status === "cancelled" ? "line-through" : ""}`}>{c.address} • since {prettyDate(c.start_date)}{c.status === "cancelled" && c.ended_on ? ` • ended ${prettyDate(c.ended_on)}` : c.status === "paused" ? " • paused" : ""}</div>
            </div>
            <div className="text-right shrink-0">
              <div className="font-semibold">{money(c.earned)}</div>
              <div className="muted">{c.months} mo</div>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
  const payoutsCard = (
    <div className="card">
      <h2 className="h2">Payout history</h2>
      {payouts.length === 0 ? <p className="muted mt-1">No payouts yet.</p> : (
        <ul className="divide-y mt-1">
          {payouts.map((p) => <li key={p.id} className="flex justify-between py-2"><span>{prettyDate(p.paid_on)}{p.note ? ` • ${p.note}` : ""}</span><span className="font-semibold">{money(p.amount)}</span></li>)}
        </ul>
      )}
    </div>
  );

  const schedule = (
    <div className="card flex items-center justify-between gap-3">
      <div>
        <div className="font-semibold">Next payout: {prettyDate(nextPayoutDate())}</div>
        <div className="muted">Door knockers are paid on the {PAYOUT_DAY}th of every month.</div>
      </div>
      <div className="text-right shrink-0"><div className="text-xl font-bold text-green-700">{money(r.owed)}</div><div className="muted">owed</div></div>
    </div>
  );
  return (
    <>
      {schedule}
      {royaltyCard}
      {customersCard}
      {payoutsCard}
      {self ? <PayoutHandleForm method={who.payout_method} handle={who.payout_handle} /> : (
        <p className="muted">Pay them on: {who.payout_method ? `${who.payout_method} ${who.payout_handle || ""}` : "not set yet"}</p>
      )}
    </>
  );
}
