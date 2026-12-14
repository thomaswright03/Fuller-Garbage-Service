import { db } from "@/lib/db";
import { knockerSummary } from "@/lib/payouts";
import { knockPlan } from "@/lib/pay";
import { money, prettyDate, todayISO } from "@/lib/util";
import Icon from "@/components/Icon";
import Avatar from "@/components/Avatar";
import { CardTitle } from "@/components/ProfileHeader";
import PayoutHandleForm from "@/components/PayoutHandleForm";

type Person = { id: number; name: string; royalty_monthly: number; knock_first: number | null; payout_method: string | null; payout_handle: string | null };
type Client = { id: number; name: string; address: string; status: string; start_date: string | null; ended_on: string | null };

/**
 * A door knocker's pay, by the same rules as the owner's Payouts page: a customer counts on payday
 * once they have paid that month's bill and are still with us.
 */
export default async function RoyaltyDetail({ userId, self }: { userId: number; self: boolean }) {
  const sql = await db();
  const [who] = await sql<Person[]>`select id, name, royalty_monthly::float, knock_first::float, payout_method, payout_handle from users where id = ${userId}`;
  const plan = knockPlan(who);
  const s = await knockerSummary(who.id);
  const clients = await sql<Client[]>`
    select id, name, address, status, start_date::text, ended_on::text from clients where signed_by = ${who.id} order by start_date desc nulls last, id desc`;
  const payouts = await sql<{ id: number; amount: number; paid_on: string; note: string | null }[]>`
    select id, amount::float as amount, paid_on::text, note from payouts where user_id = ${who.id} and kind = 'royalty' order by paid_on desc, id desc limit 20`;
  const paidAll = payouts.reduce((a, p) => a + Number(p.amount), 0);
  const days = Math.max(0, Math.round((new Date(s.payDate + "T12:00:00").getTime() - new Date(todayISO() + "T12:00:00").getTime()) / 86400000));
  const base = (id: string) => id.split("-")[0];
  const first = new Set(s.firsts.map((c) => base(c.id))), again = new Set(s.staying.map((c) => base(c.id))), waiting = new Set(s.waiting.map((c) => c.id));

  const schedule = (
    <div className="card hero-card relative overflow-hidden">
      <div className="absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10" aria-hidden />
      <div className="absolute -right-2 bottom-[-3.5rem] h-28 w-28 rounded-full bg-white/5" aria-hidden />
      <div className="relative">
        <div className="text-sm font-medium text-white/80">On track for {self ? "your" : "their"} next payday</div>
        <div className="mt-1 text-4xl sm:text-5xl font-bold tracking-tight num">{money(s.onTrack)}</div>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 font-medium"><Icon name="calendar" size={14} />Payday {prettyDate(s.payDate)}</span>
          <span className="text-white/75">{days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}</span>
        </div>
        {s.owed > 0 && <p className="mt-3 text-sm font-medium text-white">Plus {money(s.owed)} still owed from earlier paydays.</p>}
        <p className="mt-3 text-xs text-white/70">A sale counts as soon as the customer&apos;s card is charged, and it&apos;s paid on the next payday.{s.waiting.length > 0 ? ` ${s.waiting.length} of ${self ? "yours" : "theirs"} ${s.waiting.length === 1 ? "hasn't" : "haven't"} added a card yet.` : ""}</p>
      </div>
    </div>
  );
  const tile = (value: React.ReactNode, label: string, strong = false) => (
    <div className={`stat-tile min-w-0 px-2 py-3 text-center ${strong ? "!bg-[var(--accent-soft)] !border-transparent" : ""}`}>
      <div className={`text-xl sm:text-2xl font-bold num ${strong ? "text-[var(--accent-text)]" : ""}`}>{value}</div>
      <div className="text-[11px] sm:text-xs text-[var(--muted)] leading-tight">{label}</div>
    </div>
  );
  const planCard = (
    <div className="card space-y-3">
      <CardTitle icon="dollar">How {self ? "you get" : "they get"} paid</CardTitle>
      <p className="text-sm font-medium">{plan.label}</p>
      <div className="grid grid-cols-3 gap-2">
        {tile(s.firsts.length, `new, card charged × ${money(plan.first)}`)}
        {tile(s.staying.length, `monthly payments × ${money(plan.monthly)}`)}
        {tile(s.waiting.length, "no card yet")}
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3 py-2"><span className="text-xs text-[var(--muted)]">Paid out so far</span><span className="font-semibold num">{money(paidAll)}</span></div>
        <div className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3 py-2"><span className="text-xs text-[var(--muted)]">Owed from earlier</span><span className="font-semibold num">{money(s.owed)}</span></div>
      </div>
      <p className="text-xs text-[var(--muted)]">Paydays are the 10th, the 20th and the last day of the month. Each one covers the customers charged since the payday before. A customer who cancels before payday isn&apos;t counted.</p>
    </div>
  );
  const cancelled = clients.filter((c) => c.status === "cancelled").length;
  const customersCard = (
    <details className="card group" open={clients.length <= 5}>
      <summary className="cursor-pointer">
        <CardTitle icon="customers" right={<span className="flex items-center gap-2 text-xs text-[var(--muted)]"><span className="pill bg-[var(--accent-soft)] text-[var(--accent-text)] text-[11px] py-0.5">{clients.length - cancelled} active</span>{cancelled ? <span className="pill bg-red-100 text-red-800 text-[11px] py-0.5">{cancelled} canceled</span> : null}</span>}>Customers {self ? "I" : "they"} signed</CardTitle>
      </summary>
      {clients.length === 0 && <p className="muted mt-3">None yet. Signups show up here.</p>}
      <ul className="mt-3 space-y-1.5">
        {clients.map((c) => {
          const gone = c.status === "cancelled";
          const key = "c" + c.id;
          const amount = (first.has(key) ? plan.first : 0) + (again.has(key) ? plan.monthly : 0);
          return (
            <li key={c.id} className="flex items-center gap-3 rounded-xl px-2.5 py-2">
              <Avatar name={c.name} className={`h-9 w-9 text-xs font-semibold ${gone ? "bg-[var(--surface-2)] text-[var(--muted)]" : "bg-[var(--accent-soft)] text-[var(--accent-text)]"}`} />
              <div className="min-w-0 flex-1">
                <div className={`font-medium truncate ${gone ? "line-through text-[var(--muted)]" : ""}`}>{c.name}</div>
                <div className={`text-xs text-[var(--muted)] truncate ${gone ? "line-through" : ""}`}>{c.address.split(",")[0]} · since {prettyDate(c.start_date)}{gone && c.ended_on ? ` · ended ${prettyDate(c.ended_on)}` : ""}</div>
              </div>
              <div className="text-right shrink-0">
                {gone ? <span className="pill bg-red-100 text-red-800 text-[11px] py-0.5">Canceled</span>
                  : waiting.has(key) ? <span className="pill bg-amber-100 text-amber-800 text-[11px] py-0.5">No card yet</span>
                  : amount > 0 ? <><div className="font-semibold num">{money(amount)}</div><div className="text-xs text-[var(--muted)]">this payday</div></>
                  : <span className="pill bg-emerald-100 text-emerald-800 text-[11px] py-0.5">Paying</span>}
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
      {payouts.length === 0 ? <p className="mt-3 rounded-xl border border-dashed border-[var(--border-strong)] py-5 text-center text-sm text-[var(--muted)]">No payouts yet. The next payday is {prettyDate(s.payDate)}.</p> : (
        <ul className="mt-3 space-y-1.5">
          {payouts.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-xl px-2.5 py-2">
              <span className="grid place-items-center h-8 w-8 shrink-0 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]"><Icon name="check" size={15} /></span>
              <span className="flex-1 min-w-0 truncate text-sm">{prettyDate(p.paid_on)}{p.note ? <span className="text-[var(--muted)]"> · {p.note.replace(/\s*\(period:[^)]*\)/, "")}</span> : null}</span>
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
      {planCard}
      {customersCard}
      {payoutsCard}
      {self ? <PayoutHandleForm method={who.payout_method} handle={who.payout_handle} /> : (
        <p className="card flex items-center gap-2 text-sm"><Icon name="sparkle" size={16} className="text-[var(--muted)]" /><span className="text-[var(--muted)]">Pay them on</span><span className="font-medium">{who.payout_method ? `${who.payout_method} ${who.payout_handle || ""}` : "not set yet"}</span></p>
      )}
    </>
  );
}
