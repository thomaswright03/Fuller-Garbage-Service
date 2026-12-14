import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { ownerSettings } from "@/lib/owner";
import { editUnlocked } from "@/lib/pin";
import { UNPAID_RULE_FROM } from "@/lib/stops";
import { PAYMENT_METHODS, money, todayISO } from "@/lib/util";
import ProgressRing from "@/components/ProgressRing";
import PinUnlock from "@/components/PinUnlock";
import { deletePayment, recordPayment } from "../../../actions";

export const metadata = { title: "Payments" };
export const dynamic = "force-dynamic";

type Row = { id: number; name: string; address: string; price: number; method: string | null; handle: string | null; phone: string | null; since: string; autopay: boolean; last_paid: string | null; due: string; days_late: number };
type Pay = { id: number; client_id: number; name: string; address: string; amount: number; paid_on: string; method: string | null };
const short = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * Customer payments. Each customer pays at sign-up and then every month on their own date (a month after
 * their last payment). This page shows who is paid up, who is late and who never added a card.
 */
export default async function Payments({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const me = await requireOwner();
  const sql = await db();
  const st = await ownerSettings();
  const today = todayISO();
  const { m } = await searchParams;
  const thisMonth = today.slice(0, 7);
  const month = /^\d{4}-\d{2}$/.test(m || "") && m! <= thisMonth ? m! : thisMonth;
  const [y, mo] = month.split("-").map(Number);
  const from = `${month}-01`;
  const to = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  const label = new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const prev = new Date(Date.UTC(y, mo - 2, 15)).toISOString().slice(0, 7);
  const next = new Date(Date.UTC(y, mo, 15)).toISOString().slice(0, 7);
  const unlocked = await editUnlocked(me.id);

  // Every current customer, with the day their next payment is due.
  const rows = await sql<Row[]>`
    select c.id, c.name, c.address, coalesce(c.monthly_price, ${st.monthly_price})::float as price, c.payment_method as method, c.payment_handle as handle, c.phone,
      coalesce(c.start_date, c.created_at::date)::text as since,
      (c.stripe_subscription_id is not null) as autopay,
      lp.last_paid::text as last_paid,
      coalesce((lp.last_paid + interval '1 month')::date, coalesce(c.start_date, c.created_at::date))::text as due,
      (${today}::date - coalesce((lp.last_paid + interval '1 month')::date, coalesce(c.start_date, c.created_at::date)))::int as days_late
    from clients c
    left join lateral (select max(paid_on) as last_paid from payments where client_id = c.id) lp on true
    where c.status <> 'cancelled' and coalesce(c.start_date, c.created_at::date) <= ${today}
    order by 12 desc, c.name`;
  const noCard = rows.filter((r) => !r.last_paid);
  const late = rows.filter((r) => r.last_paid && r.days_late > 0);
  const paidUp = rows.filter((r) => r.last_paid && r.days_late <= 0).sort((a, b) => a.due.localeCompare(b.due));
  const ruleOn = today >= UNPAID_RULE_FROM;
  const off = (r: Row) => ruleOn && r.days_late > st.unpaid_off_day;
  const offCount = rows.filter(off).length;

  const pays = await sql<Pay[]>`
    select p.id, p.client_id, c.name, c.address, p.amount::float as amount, p.paid_on::text as paid_on, p.method
    from payments p join clients c on c.id = p.client_id
    where p.paid_on between ${from} and ${to}
    order by p.paid_on desc, p.id desc`;
  const collected = pays.reduce((a, p) => a + p.amount, 0);

  const card = (r: Row, kind: "late" | "nocard") => (
    <div key={r.id} className={`card space-y-2 border-l-4 ${kind === "late" ? "border-l-red-500" : "border-l-amber-400"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/owner/customers/${r.id}`} className="block truncate font-semibold hover:underline">{r.name}</Link>
          <div className="truncate text-xs text-[var(--muted)]">{r.address.split(",")[0]}{r.autopay ? " · card on autopay" : ""}</div>
          <div className="text-xs">
            {kind === "late"
              ? <span className="font-semibold text-red-600">Was due {short(r.due)} · {r.days_late} {r.days_late === 1 ? "day" : "days"} late</span>
              : <span className="font-semibold text-amber-700">Signed up {short(r.since)} · no payment yet</span>}
            {off(r) ? <span className="text-[var(--muted)]"> · off the crew&apos;s routes</span> : null}
          </div>
          <div className="text-xs text-[var(--muted)]">{r.phone ? <a href={`tel:${r.phone}`} className="underline underline-offset-2">{r.phone}</a> : "No phone on file"}</div>
        </div>
        <div className="text-right text-lg font-bold num">{money(r.price)}</div>
      </div>
      <form action={recordPayment} className="flex gap-2">
        <input type="hidden" name="client_id" value={r.id} />
        <input type="hidden" name="paid_on" value={today} />
        <input name="amount" inputMode="decimal" aria-label="Amount paid" className="input w-24 py-2" defaultValue={r.price.toFixed(2)} required />
        <select name="method" aria-label="How they paid" className="input min-w-0 flex-1 py-2" defaultValue={r.method || ""}>
          <option value="">How?</option>
          {PAYMENT_METHODS.map((x) => <option key={x}>{x}</option>)}
        </select>
        <button className="btn-primary shrink-0 py-2">Mark paid</button>
      </form>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="text-center"><h1 className="h1">Payments</h1><p className="muted">Customers pay by card when they sign up, then again every month on that same date. Card payments show up here by themselves.</p></div>

      <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-4 rounded-2xl border border-[var(--border)] bg-[linear-gradient(135deg,color-mix(in_srgb,var(--accent)_22%,var(--surface)),var(--surface))] p-4 sm:p-5">
        <ProgressRing done={paidUp.length} total={rows.length} label="customers paid up" />
        <div className="flex flex-wrap justify-center gap-x-10 gap-y-3 text-center">
          <Big n={String(late.length)} t={late.length === 1 ? "payment late" : "payments late"} warn={late.length > 0} />
          <Big n={String(noCard.length)} t="no card yet" warn={noCard.length > 0} />
        </div>
      </div>

      {(late.length > 0 || noCard.length > 0) && (
        <p className="rounded-xl border border-amber-400/50 bg-amber-400/10 px-4 py-3 text-sm text-amber-800">
          {ruleOn
            ? <>A customer who is more than {st.unpaid_off_day} {st.unpaid_off_day === 1 ? "day" : "days"} late comes off the can crew&apos;s routes until they pay{offCount ? ` (${offCount} right now)` : ""}. </>
            : <>Starting in January, a customer who is more than {st.unpaid_off_day} {st.unpaid_off_day === 1 ? "day" : "days"} late comes off the can crew&apos;s routes until they pay. </>}
          The number of days is in <Link href="/owner/settings" className="font-semibold underline underline-offset-2">Settings</Link>.
        </p>
      )}

      {late.length > 0 && (
        <section className="space-y-2">
          <h2 className="h2">Late · {late.length}</h2>
          <div className="grid gap-2 lg:grid-cols-2">{late.map((r) => card(r, "late"))}</div>
        </section>
      )}

      {noCard.length > 0 && (
        <section className="space-y-2">
          <h2 className="h2">No card yet · {noCard.length}</h2>
          <p className="muted text-sm">They signed up at the door but haven&apos;t paid from their sign-up link.</p>
          <div className="grid gap-2 lg:grid-cols-2">{noCard.map((r) => card(r, "nocard"))}</div>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="h2">Paid up · {paidUp.length}</h2>
        {rows.length === 0 && <p className="card muted text-center">No customers yet.</p>}
        {rows.length > 0 && paidUp.length === 0 && <p className="card muted text-center">Nobody is paid up right now.</p>}
        {paidUp.length > 0 && (
          <ul className="card divide-y divide-[var(--border)] py-1">
            {paidUp.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500 text-xs font-bold text-white">✓</span>
                <span className="min-w-0 flex-1"><Link href={`/owner/customers/${r.id}`} className="font-medium hover:underline">{r.name}</Link><span className="block truncate text-xs text-[var(--muted)]">{r.address.split(",")[0]}{r.autopay ? " · autopay" : ""}</span></span>
                <span className="text-right text-xs text-[var(--muted)]">Next payment<br /><b className="text-sm text-[var(--text)]">{short(r.due)}</b></span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="h2">Money in · {label}</h2>
          <div className="flex gap-2 text-sm font-semibold">
            <Link href={`?m=${prev}`} className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 hover:bg-[var(--surface-2)]" aria-label="Earlier month">‹</Link>
            {month < thisMonth && <Link href={`?m=${next}`} className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 hover:bg-[var(--surface-2)]" aria-label="Later month">›</Link>}
          </div>
        </div>
        <p className="muted text-sm">{money(collected)} from {pays.length} {pays.length === 1 ? "payment" : "payments"}.</p>
        {pays.length > 0 && !unlocked && <PinUnlock what="a recorded payment (to remove one)" />}
        {pays.length > 0 && (
          <ul className="card divide-y divide-[var(--border)] py-1">
            {pays.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1"><Link href={`/owner/customers/${p.client_id}`} className="font-medium hover:underline">{p.name}</Link><span className="block truncate text-xs text-[var(--muted)]">{p.address.split(",")[0]} · {short(p.paid_on)}{p.method ? ` · ${p.method}` : ""}</span></span>
                <span className="font-semibold num">{money(p.amount)}</span>
                {unlocked && <form action={deletePayment}><input type="hidden" name="id" value={p.id} /><button className="text-xs font-semibold text-red-600">Remove</button></form>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Big({ n, t, warn }: { n: string; t: string; warn?: boolean }) {
  return <div><div className={`text-2xl font-bold num ${warn ? "text-amber-600" : ""}`}>{n}</div><div className="text-xs text-[var(--muted)]">{t}</div></div>;
}
