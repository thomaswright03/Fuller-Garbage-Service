import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { ownerSettings } from "@/lib/owner";
import { editUnlocked } from "@/lib/pin";
import { PAYMENT_METHODS, money, todayISO } from "@/lib/util";
import ProgressRing from "@/components/ProgressRing";
import PinUnlock from "@/components/PinUnlock";
import { deletePayment, recordPayment } from "../../../actions";

export const dynamic = "force-dynamic";

type Row = { id: number; name: string; address: string; price: number; method: string | null; handle: string | null; phone: string | null; is_new: boolean; autopay: boolean; pay_id: number | null; paid: number | null; paid_on: string | null; paid_method: string | null };
const short = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Customer payments: bills are due on the 1st. Who has paid this month, and who is left. */
export default async function Payments({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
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
  const unlocked = await editUnlocked(me.id);

  // Everyone who was a customer at some point in the month and isn't cancelled before it began.
  const rows = await sql<Row[]>`
    select c.id, c.name, c.address, coalesce(c.monthly_price, ${st.monthly_price})::float as price, c.payment_method as method, c.payment_handle as handle, c.phone,
      (coalesce(c.start_date, c.created_at::date) >= ${from}) as is_new,
      (c.stripe_subscription_id is not null) as autopay,
      p.id as pay_id, p.amount::float as paid, p.paid_on::text as paid_on, p.method as paid_method
    from clients c
    left join lateral (select id, amount, paid_on, method from payments where client_id = c.id and for_month = ${month} order by paid_on desc, id desc limit 1) p on true
    where coalesce(c.start_date, c.created_at::date) <= ${to}
      and (p.id is not null or not (c.status = 'cancelled' and (c.ended_on is null or c.ended_on <= ${to})))
    order by c.name`;
  const unpaid = rows.filter((r) => r.pay_id == null);
  const paid = rows.filter((r) => r.pay_id != null);
  const collected = paid.reduce((a, r) => a + (r.paid || 0), 0);
  const expected = rows.reduce((a, r) => a + (r.pay_id != null ? r.paid || 0 : r.price), 0);
  const future = month > today.slice(0, 7);
  const late = !future && (month < today.slice(0, 7) || Number(today.slice(8, 10)) >= st.unpaid_off_day);

  return (
    <div className="space-y-5">
      <div className="text-center"><h1 className="h1">Payments</h1><p className="muted">Card payments tick themselves off here. Mark anyone who paid another way by hand.</p></div>
      <div className="flex items-center justify-center gap-3 sm:gap-6">
        <Link href={`?m=${prev}`} className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-2xl font-bold hover:bg-[var(--surface-2)]" aria-label="Earlier month">‹</Link>
        <div className="min-w-0 text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-[var(--muted)]">Bill for</div>
          <div className="text-3xl font-extrabold tracking-tight sm:text-5xl">{label}</div>
        </div>
        {month < today.slice(0, 7) ? <Link href={`?m=${next}`} className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-2xl font-bold hover:bg-[var(--surface-2)]" aria-label="Later month">›</Link> : <span className="h-12 w-12 shrink-0" />}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-4 rounded-2xl border border-[var(--border)] bg-[linear-gradient(135deg,color-mix(in_srgb,var(--accent)_22%,var(--surface)),var(--surface))] p-4 sm:p-5">
        <ProgressRing done={paid.length} total={rows.length} label="customers paid" />
        <div className="flex flex-wrap justify-center gap-x-10 gap-y-3 text-center">
          <Big n={money(collected)} t={`collected of ${money(expected)}`} />
          <Big n={String(unpaid.length)} t={unpaid.length === 1 ? "customer left to pay" : "customers left to pay"} warn={unpaid.length > 0} />
        </div>
      </div>

      {month >= "2027-01" && unpaid.length > 0 && <p className="rounded-xl border border-amber-400/50 bg-amber-400/10 px-4 py-3 text-sm text-amber-800">{late ? `These ${unpaid.length} are off the can crew's routes` : `From the ${ordinal(st.unpaid_off_day)}, anyone still unpaid comes off the can crew's routes`} until they are marked paid. New customers are covered for the month they signed up. The day is in <Link href="/owner/settings" className="font-semibold underline underline-offset-2">Settings</Link>.</p>}

      <section className="space-y-2">
        <h2 className="h2">Haven&apos;t paid yet · {unpaid.length}</h2>
        {unpaid.length === 0 && <p className="card muted text-center">{rows.length ? "Everyone has paid for this month." : "No customers for this month yet."}</p>}
        <div className="grid gap-2 lg:grid-cols-2">
          {unpaid.map((r) => (
            <div key={r.id} className="card space-y-2 border-l-4 border-l-amber-400">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link href={`/owner/customers/${r.id}`} className="block truncate font-semibold hover:underline">{r.name}</Link>
                  <div className="truncate text-xs text-[var(--muted)]">{r.address.split(",")[0]}{r.is_new ? " · new this month" : ""}{r.autopay ? " · card on autopay" : ""}</div>
                  <div className="text-xs text-[var(--muted)]">{r.method ? <>Pays with <b className="text-[var(--text)]">{r.method}</b>{r.handle ? ` · ${r.handle}` : ""}</> : "No payment method on file"}{r.phone ? <> · <a href={`tel:${r.phone}`} className="underline underline-offset-2">{r.phone}</a></> : null}</div>
                </div>
                <div className="text-right text-lg font-bold num">{money(r.price)}</div>
              </div>
              <form action={recordPayment} className="flex gap-2">
                <input type="hidden" name="client_id" value={r.id} />
                <input type="hidden" name="for_month" value={month} />
                <input type="hidden" name="paid_on" value={today} />
                <input name="amount" inputMode="decimal" aria-label="Amount paid" className="input w-24 py-2" defaultValue={r.price.toFixed(2)} required />
                <select name="method" aria-label="How they paid" className="input min-w-0 flex-1 py-2" defaultValue={r.method || ""}>
                  <option value="">How?</option>
                  {PAYMENT_METHODS.map((x) => <option key={x}>{x}</option>)}
                </select>
                <button className="btn-primary shrink-0 py-2">Mark paid</button>
              </form>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="h2">Paid · {paid.length}</h2>
        {paid.length > 0 && !unlocked && <PinUnlock what="a recorded payment (to remove one)" />}
        {paid.length > 0 && (
          <ul className="card divide-y divide-[var(--border)] py-1">
            {paid.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500 text-[11px] font-bold text-white">✓</span>
                <span className="min-w-0 flex-1"><Link href={`/owner/customers/${r.id}`} className="font-medium hover:underline">{r.name}</Link><span className="block truncate text-xs text-[var(--muted)]">{r.address.split(",")[0]} · {r.paid_on ? short(r.paid_on) : ""}{r.paid_method ? ` · ${r.paid_method}` : ""}</span></span>
                <span className="font-semibold num">{money(r.paid)}</span>
                {unlocked && <form action={deletePayment}><input type="hidden" name="id" value={r.pay_id!} /><button className="text-xs font-semibold text-red-600">Remove</button></form>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function Big({ n, t, warn }: { n: string; t: string; warn?: boolean }) {
  return <div><div className={`text-2xl font-bold num ${warn ? "text-amber-600" : ""}`}>{n}</div><div className="text-xs text-[var(--muted)]">{t}</div></div>;
}
