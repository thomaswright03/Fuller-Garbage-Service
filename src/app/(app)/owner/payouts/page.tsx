import MarkPaidForm from "@/components/MarkPaidForm";
import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { ownerSettings } from "@/lib/owner";
import { currentPay, earlierOwed, latestPay, periodPay, shortDay as short, type Cust } from "@/lib/payouts";
import { editUnlocked } from "@/lib/pin";
import { money, prettyDate, todayISO } from "@/lib/util";
import Avatar from "@/components/Avatar";
import Icon from "@/components/Icon";
import PayLink from "@/components/PayLink";
import PinUnlock from "@/components/PinUnlock";
import ProgressRing from "@/components/ProgressRing";
import { removePayout } from "../../../actions";

export const dynamic = "force-dynamic";

function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/**
 * Payouts by pay period: work from the 10th to the 9th is paid on the 10th. Can crew on the left,
 * door knockers on the right. The pay rules live in lib/payouts.ts.
 */
export default async function Payouts({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const me = await requireOwner();
  const sql = await db();
  const st = await ownerSettings();
  const day = st.payout_day || 10;
  const today = todayISO();
  const { p } = await searchParams;
  const running = currentPay(today, day);
  const asked = /^\d{4}-\d{2}$/.test(p || "") ? p! : latestPay(today, day);
  const pay = asked > running ? running : asked;
  const r = await periodPay(pay);
  const { per, inProgress, crew, kn, owedOf } = r;
  const unlocked = await editUnlocked(me.id);
  const earlier = await earlierOwed(pay);
  const year = per.payDate.slice(0, 4);
  const ytd = await sql<{ user_id: number; kind: string; amt: number }[]>`select user_id, kind, sum(amount)::float as amt from payouts where to_char(paid_on, 'YYYY') = ${year} group by user_id, kind`;
  const yearPaid = (id: number, kind: string) => ytd.find((x) => x.user_id === id && x.kind === kind)?.amt || 0;
  const made = await sql<{ id: number; name: string | null; kind: string; amount: number; paid_on: string }[]>`
    select p.id, u.name, p.kind, p.amount::float as amount, p.paid_on::text as paid_on from payouts p left join users u on u.id = p.user_id
    where p.period_from = ${per.from} or (p.period_from is null and p.note like ${"%" + per.tag}) order by p.created_at desc`;
  // Someone with both jobs has two profiles: show what the two add up to.
  const both = (id: number, twin: number | null, mine: number) => {
    if (!twin) return null;
    const other = crew.find((c) => c.u.id === twin)?.earned ?? kn.find((c) => c.k.id === twin)?.earned;
    return other == null ? null : mine + other;
  };
  const allPaid = !inProgress && r.toPay > 0 && r.paidCount === r.toPay;
  const note = `${short(per.from)} - ${short(per.to)}`;

  return (
    <div className="space-y-5">
      <div className="text-center"><h1 className="h1">Payouts</h1><p className="muted">Work from the {ordinal(day)} to the {ordinal(day === 1 ? 28 : day - 1)} is paid on the {ordinal(day)}.</p></div>
      {/* The pay period: big and centered, arrows on each side. */}
      <div className="flex items-center justify-center gap-3 sm:gap-6">
        <Link href={`?p=${per.prev}`} className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-2xl font-bold hover:bg-[var(--surface-2)]" aria-label="Earlier period">‹</Link>
        <div className="min-w-0 text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-[var(--muted)]">Pay period{inProgress ? " · still running" : ""}</div>
          <div className="text-3xl font-extrabold tracking-tight num sm:text-5xl">{short(per.from)} – {short(per.to)}</div>
          <div className={`mt-1 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${allPaid ? "bg-emerald-500/15 text-emerald-700" : !inProgress && r.owed > 0 ? "bg-amber-400/25 text-amber-800" : "bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))] text-[var(--accent-text)]"}`}>
            {inProgress ? `Payday is ${prettyDate(per.payDate)}` : allPaid ? "Everyone is paid" : r.toPay === 0 ? "Nothing to pay" : `Due ${prettyDate(per.payDate)}`}
          </div>
        </div>
        {pay < running ? <Link href={`?p=${per.next}`} className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-2xl font-bold hover:bg-[var(--surface-2)]" aria-label="Later period">›</Link> : <span className="h-12 w-12 shrink-0" />}
      </div>

      {earlier.length > 0 && (
        <div className="rounded-xl border border-amber-400/50 bg-amber-400/10 px-4 py-3 text-sm text-amber-800">
          <b>Still owed from earlier periods.</b>
          <ul className="mt-1 space-y-0.5">
            {earlier.map((e) => <li key={e.pay}><Link href={`?p=${e.pay}`} className="font-semibold underline underline-offset-2">{short(e.from)} – {short(e.to)}</Link>: {money(e.owed)} to {e.people} {e.people === 1 ? "person" : "people"}</li>)}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-4 rounded-2xl border border-[var(--border)] bg-[linear-gradient(135deg,color-mix(in_srgb,var(--accent)_22%,var(--surface)),var(--surface))] p-4 sm:p-5">
        {!inProgress && <ProgressRing done={r.paidCount} total={r.toPay} label={r.toPay === 1 ? "employee paid" : "employees paid"} />}
        <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-3 text-center">
          <Big n={money(r.crewTotal)} t={inProgress ? "can crew earned so far" : "can crew earned"} />
          <Big n={money(r.knTotal)} t={inProgress ? "door knockers earned so far" : "door knockers earned"} />
          {inProgress ? <Big n={prettyDate(per.payDate)} t="nothing is owed until payday" /> : <Big n={money(r.owed)} t="owed now" accent />}
        </div>
      </div>

      {!inProgress && r.owed > 0 && !unlocked && <PinUnlock what="payouts (to mark people paid)" />}

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <section className="space-y-3">
          <div className="text-center"><h2 className="h2 inline-flex items-center gap-2"><Icon name="truck" size={18} className="text-[var(--muted)]" />Can crew</h2><div className="text-sm text-[var(--muted)]">{crew.length} {crew.length === 1 ? "person" : "people"}</div></div>
          {crew.map((c) => (
            <PayCard key={c.u.id} u={c.u} rate={c.rate} earned={c.earned} paid={c.paid} paidOn={c.paidOn} frozen={c.frozen} owed={owedOf(c)} kind="pay" pay={pay} note={`${note} can crew pay`}
              inProgress={inProgress} unlocked={unlocked} yearPaid={yearPaid(c.u.id, "pay")} year={year} combined={both(c.u.id, c.u.twin_id, c.earned)} otherJob="door knocker">
              <div className={`grid gap-1.5 ${c.stats.length === 4 ? "grid-cols-4" : "grid-cols-3"}`}>
                {c.stats.map((x) => (
                  <div key={x.t} className="rounded-xl bg-[var(--surface-2,rgba(0,0,0,.04))] px-2 py-1.5 text-center">
                    <div className={`text-lg font-bold num ${x.warn ? "text-amber-600" : ""}`}>{x.n}</div>
                    <div className="text-[10px] leading-tight text-[var(--muted)]">{x.t}</div>
                  </div>
                ))}
              </div>
              {c.runs.some((x) => !x.counted) && (
                <details className="rounded-xl border border-amber-400/50 bg-amber-400/10 px-3 py-2 text-xs text-amber-800">
                  <summary className="cursor-pointer font-semibold">{c.runs.filter((x) => !x.counted).length} zone {c.runs.filter((x) => !x.counted).length === 1 ? "run" : "runs"} not paid: under {st.run_done_share}% of the zone was done</summary>
                  <ul className="mt-1 space-y-0.5">{c.runs.filter((x) => !x.counted).map((x) => <li key={x.zone + x.date + x.kind}>{short(x.date)} · {x.zone} · {x.kind === "out" ? "curb run" : "back-up run"}: {x.handled} of {x.size} houses</li>)}</ul>
                </details>
              )}
            </PayCard>
          ))}
          {crew.length === 0 && <p className="card muted">No can crew yet.</p>}
        </section>

        <section className="space-y-3">
          <div className="text-center"><h2 className="h2 inline-flex items-center gap-2"><Icon name="door" size={18} className="text-[var(--muted)]" />Door knockers</h2><div className="text-sm text-[var(--muted)]">{kn.length} {kn.length === 1 ? "person" : "people"}</div></div>
          {kn.map((c) => (
            <PayCard key={c.k.id} u={c.k} rate={c.plan.label} earned={c.earned} paid={c.paid} paidOn={c.paidOn} frozen={c.frozen} owed={owedOf(c)} kind="royalty" pay={pay} note={`${note} door knocking pay`}
              inProgress={inProgress} unlocked={unlocked} yearPaid={yearPaid(c.k.id, "royalty")} year={year} combined={both(c.k.id, c.k.twin_id, c.earned)} otherJob="can crew">
              <div className="space-y-1.5 rounded-xl bg-[var(--surface-2,rgba(0,0,0,.04))] px-3 py-2 text-sm">
                <CustList n={c.firsts.length} label={`new ${c.firsts.length === 1 ? "customer" : "customers"} who paid × ${money(c.plan.first)}`} list={c.firsts} />
                {c.plan.monthly > 0 && <CustList n={c.staying.length} label={`earlier ${c.staying.length === 1 ? "customer" : "customers"} who paid again × ${money(c.plan.monthly)}`} list={c.staying} />}
                <CustList n={c.waiting.length} label={`${c.waiting.length === 1 ? "hasn't" : "haven't"} paid this month's bill yet (not counted)`} list={c.waiting} warn />
              </div>
            </PayCard>
          ))}
          {kn.length === 0 && <p className="card muted">No door knockers yet.</p>}
        </section>
      </div>

      <section className="card space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="h2">Payments made for this period · {made.length}</h2>
          <a href={`/owner/payouts/export?p=${pay}`} className="btn-secondary py-1.5 text-sm">Download spreadsheet (CSV)</a>
        </div>
        {made.length === 0 ? <p className="muted">Nothing paid yet.</p> : (
          <ul className="divide-y divide-[var(--border)]">
            {made.map((m) => (
              <li key={m.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1"><span className="font-medium">{m.name || "Removed person"}</span><span className="text-[var(--muted)]"> · {m.kind === "royalty" ? "door knocking" : "can crew"} · {short(m.paid_on)}</span></span>
                <span className="font-semibold num">{money(m.amount)}</span>
                {unlocked && <form action={removePayout}><input type="hidden" name="id" value={m.id} /><button className="text-xs font-semibold text-red-600">Remove</button></form>}
              </li>
            ))}
          </ul>
        )}
        {made.length > 0 && !unlocked && <p className="text-xs text-[var(--muted)]">Enter the owner PIN to remove a payment.</p>}
      </section>
    </div>
  );
}

function Big({ n, t, accent }: { n: string; t: string; accent?: boolean }) {
  return <div><div className={`text-2xl font-bold num ${accent ? "text-[var(--accent-text)]" : ""}`}>{n}</div><div className="text-xs text-[var(--muted)]">{t}</div></div>;
}

/** "3 new customers who paid": tap to see every address. */
function CustList({ n, label, list, warn }: { n: number; label: string; list: Cust[]; warn?: boolean }) {
  if (n === 0) return warn ? null : <div className="text-[var(--muted)]"><b className="text-[var(--text)] num">0</b> {label}</div>;
  return (
    <details>
      <summary className={`cursor-pointer ${warn ? "text-amber-700" : ""}`}><b className="text-lg num">{n}</b> {label}</summary>
      <ul className="mt-1 space-y-0.5 text-xs text-[var(--text-2)]">
        {list.map((m) => <li key={m.id} className="flex justify-between gap-2"><span className="truncate">{m.address.split(",")[0]}</span><span className="shrink-0 text-[var(--muted)]">since {short(m.start)}</span></li>)}
      </ul>
    </details>
  );
}

function PayCard({ u, rate, earned, paid, paidOn, frozen, owed, kind, pay, note, inProgress, unlocked, yearPaid, year, combined, otherJob, children }: {
  u: { id: number; name: string; role: string; active: boolean; avatar: string | null; payout_method: string | null; payout_handle: string | null };
  rate: string; earned: number; paid: number; paidOn?: string; frozen: boolean; owed: number; kind: "pay" | "royalty"; pay: string; note: string;
  inProgress: boolean; unlocked: boolean; yearPaid: number; year: string; combined: number | null; otherJob: string; children: React.ReactNode;
}) {
  const status = earned === 0 && paid === 0 ? { t: "Nothing earned", c: "bg-[var(--surface-2)] text-[var(--muted)]" } : inProgress ? { t: "Still earning", c: "bg-sky-500/15 text-sky-700" } : owed === 0 ? { t: paidOn ? `Paid ${short(paidOn)}` : "Paid", c: "bg-emerald-500/15 text-emerald-700" } : { t: paid > 0 ? `${money(owed)} still owed` : "Owed", c: "bg-amber-400/25 text-amber-800" };
  return (
    <article className={`card relative space-y-3 overflow-hidden border-l-4 ${owed > 0 && !inProgress ? "border-l-amber-400" : earned > 0 && owed === 0 && !inProgress ? "border-l-emerald-500" : "border-l-[var(--border)]"}`}>
      <div className="flex items-start gap-3">
        <Avatar name={u.name} src={u.avatar} className="h-12 w-12 bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Link href={`/owner/people/${u.id}`} className="truncate font-semibold hover:underline">{u.name}</Link>
            {u.role === "owner" && <span className="rounded-full bg-[var(--text)] px-2 py-0.5 text-[11px] font-semibold text-[var(--surface)]">Owner</span>}
            {!u.active && <span className="rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">Deactivated</span>}
          </div>
          <div className="text-sm font-medium text-[var(--text-2)]">{rate}</div>
          <div className="mt-0.5 text-xs text-[var(--muted)]"><PayLink method={u.payout_method} handle={u.payout_handle} amount={!inProgress && unlocked ? owed : undefined} note={note} /></div>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold num">{money(earned)}</div>
          <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.c}`}>{status.t}</span>
        </div>
      </div>
      {children}
      <div className="flex flex-wrap justify-between gap-x-4 text-xs text-[var(--muted)]">
        <span>Paid in {year}: <b className="text-[var(--text)] num">{money(yearPaid)}</b></span>
        {combined != null && <span>Also {otherJob}. Both jobs this period: <b className="text-[var(--text)] num">{money(combined)}</b></span>}
        {frozen && <span>Locked in when paid</span>}
      </div>
      {owed > 0 && !inProgress && unlocked && <MarkPaidForm userId={u.id} name={u.name} kind={kind} pay={pay} owed={owed} />}
    </article>
  );
}
