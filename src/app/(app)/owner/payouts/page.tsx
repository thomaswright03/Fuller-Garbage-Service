import MarkPaidForm from "@/components/MarkPaidForm";
import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { knockPlan, payroll } from "@/lib/pay";
import { ownerSettings } from "@/lib/owner";
import { TZ, money, prettyDate, todayISO } from "@/lib/util";
import Avatar from "@/components/Avatar";
import Icon from "@/components/Icon";

export const dynamic = "force-dynamic";

/** Pay period that is paid on the payout day of month `pay` (YYYY-MM): the 10th of the month before .. the 9th. */
function period(pay: string, day: number) {
  const [y, m] = pay.split("-").map(Number);
  const iso = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10);
  const from = iso(y, m - 1, day), to = iso(y, m, day - 1), payDate = iso(y, m, day);
  const shift = (n: number) => new Date(Date.UTC(y, m - 1 + n, 15)).toISOString().slice(0, 7);
  return { from, to, payDate, prev: shift(-1), next: shift(1), tag: `(period:${from})` };
}
const short = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const PAY_STYLE: Record<string, { label: string; tone: string }> = {
  per_zone: { label: "Per zone run", tone: "bg-sky-500/15 text-sky-700 ring-sky-500/30" },
  per_can: { label: "Per house", tone: "bg-violet-500/15 text-violet-700 ring-violet-500/30" },
  hourly: { label: "Hourly", tone: "bg-amber-500/15 text-amber-700 ring-amber-500/30" },
  flat_zone: { label: "Flat weekly", tone: "bg-emerald-500/15 text-emerald-700 ring-emerald-500/30" },
  royalty: { label: "Royalty", tone: "bg-rose-500/15 text-rose-700 ring-rose-500/30" },
  signup: { label: "Per signup", tone: "bg-fuchsia-500/15 text-fuchsia-700 ring-fuchsia-500/30" },
};

/**
 * Payouts by pay period: work from the 10th to the 9th is paid on the 10th. Can crew on the left
 * (what they did and their rate), door knockers on the right (new customers and their rate).
 */
export default async function Payouts({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  await requireOwner();
  const sql = await db();
  const st = await ownerSettings();
  const day = st.payout_day || 10;
  const today = todayISO();
  // Default: the latest period that has ended (paid on the most recent payout day).
  const latestPay = Number(today.slice(8, 10)) >= day ? today.slice(0, 7) : new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 15)).toISOString().slice(0, 7);
  const { p } = await searchParams;
  const pay = /^\d{4}-\d{2}$/.test(p || "") ? p! : latestPay;
  const per = period(pay, day);
  const inProgress = per.to >= today;
  const [rp] = await sql<{ value: string }[]>`select value from settings where key = 'zone_run_pay'`;
  const runPay = rp && rp.value !== "" ? Number(rp.value) : 20;

  // Can crew
  // Owners show up too when they did crew work ("Work as me"); they're paid on their own plan.
  const crewUsers = await sql<{ id: number; name: string; role: string; avatar: string | null; payout_method: string | null; payout_handle: string | null; pay_type: string; hourly_rate: number; per_can_rate: number }[]>`
    select id, name, role, avatar, payout_method, payout_handle, pay_type, hourly_rate, per_can_rate from users where active and role in ('employee', 'owner') order by role = 'owner', name`;
  const lines = await payroll(per.from, per.to < today ? per.to : today);
  const stops = await sql<{ user_id: number; done: number; skipped: number; days: number }[]>`
    select user_id, count(*) filter (where status = 'done')::int as done, count(*) filter (where status = 'skipped')::int as skipped,
      count(distinct service_date)::int as days
    from services where service_date between ${per.from} and ${per.to} and user_id is not null group by user_id`;
  // Crew pay and door knocking pay are tracked apart (an owner can have both).
  const paidFor = await sql<{ user_id: number; kind: string; amt: number; on: string }[]>`
    select user_id, kind, sum(amount)::float as amt, max(paid_on)::text as on from payouts where note like ${"%" + per.tag} group by user_id, kind`;

  // Door knockers: new customers they signed in the period (their own signups, or their pins that became customers).
  const knockers = await sql<{ id: number; name: string; role: string; avatar: string | null; payout_method: string | null; payout_handle: string | null; royalty_monthly: number; knock_first: number | null }[]>`
    select id, name, role, avatar, payout_method, payout_handle, royalty_monthly, knock_first from users where active and role in ('knocker', 'owner') order by role = 'owner', name`;
  // Every customer each knocker ever signed (their own signups, or their pins that became customers).
  const signups = await sql<{ user_id: number; id: string; address: string; status: string; start: string; ended: string | null }[]>`
    select distinct on (x.user_id, c.id) x.user_id, 'c' || c.id as id, c.address, c.status, coalesce(c.start_date, c.created_at::date)::text as start, c.ended_on::text as ended
    from (select signed_by as user_id, id as client_id from clients where signed_by is not null
          union select knocked_by, client_id from leads where knocked_by is not null and client_id is not null) x
    join clients c on c.id = x.client_id
    union all
    -- Pins marked "Client" that aren't linked to a customer record yet count from the day they were marked.
    select l.knocked_by, 'l' || l.id, l.address, 'active', (l.created_at at time zone ${TZ})::date::text, null
    from leads l where l.status = 'client' and l.client_id is null and l.knocked_by is not null`;

  const crew = crewUsers.map((u) => {
    const l = lines.find((x) => x.user_id === u.id);
    const s = stops.find((x) => x.user_id === u.id);
    const paid = paidFor.find((x) => x.user_id === u.id && x.kind === "pay");
    const rate = u.pay_type === "per_zone" ? `${money(runPay)} / zone run` : u.pay_type === "per_can" ? `${money(u.per_can_rate)} / house` : u.pay_type === "hourly" ? `${money(u.hourly_rate)} / hour` : u.pay_type === "flat_zone" ? `${money(l?.zoneWeekly)} / week` : "Not paid";
    const stats = [
      u.pay_type === "per_zone" ? { n: l?.runs || 0, t: "zone runs" } : u.pay_type === "hourly" ? { n: l?.hours || 0, t: "hours" } : { n: l?.houses || 0, t: "houses" },
      { n: s?.done || 0, t: "stops done" },
      { n: s?.skipped || 0, t: "skipped", warn: (s?.skipped || 0) > 0 },
      { n: s?.days || 0, t: "days worked" },
    ];
    return { u, earned: l?.earned || 0, paid: paid?.amt || 0, paidOn: paid?.on, rate, stats };
  });
  const kn = knockers.map((k) => {
    const plan = knockPlan(k);
    const all = signups.filter((x) => x.user_id === k.id && x.start <= per.to);
    // New this period: their first-month amount. Older customers still with us: the monthly amount.
    const mine = all.filter((x) => x.start >= per.from);
    const kept = mine.filter((x) => x.status !== "cancelled");
    const staying = all.filter((x) => x.start < per.from && (!x.ended || x.ended >= per.from) && !(x.status === "cancelled" && !x.ended));
    const paid = paidFor.find((x) => x.user_id === k.id && x.kind === "royalty");
    return { k, plan, mine, staying: staying.length, earned: kept.length * plan.first + staying.length * plan.monthly, paid: paid?.amt || 0, paidOn: paid?.on };
  });
  // Owners only appear for periods they actually worked.
  const crewShown = crew.filter((c) => c.u.role !== "owner" || c.earned > 0 || c.paid > 0 || c.stats[1].n > 0);
  const knShown = kn.filter((c) => c.k.role !== "owner" || c.earned > 0 || c.paid > 0 || c.mine.length > 0);
  const crewTotal = crew.reduce((a, c) => a + c.earned, 0);
  const knTotal = kn.reduce((a, c) => a + c.earned, 0);
  const left = crew.reduce((a, c) => a + Math.max(0, c.earned - c.paid), 0) + kn.reduce((a, c) => a + Math.max(0, c.earned - c.paid), 0);

  return (
    <div className="space-y-5">
      <div className="text-center"><h1 className="h1">Payouts</h1><p className="muted">Work from the {day}th to the {day - 1}th is paid on the {day}th.</p></div>
      {/* The pay period: big and centered, arrows on each side. */}
      <div className="flex items-center justify-center gap-3 sm:gap-6">
        <Link href={`?p=${per.prev}`} className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-2xl font-bold hover:bg-[var(--surface-2)]" aria-label="Earlier period">‹</Link>
        <div className="min-w-0 text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-[var(--muted)]">Pay period{inProgress ? " · still running" : ""}</div>
          <div className="text-3xl font-extrabold tracking-tight num sm:text-5xl">{short(per.from)} – {short(per.to)}</div>
          <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))] px-3 py-1 text-sm font-semibold text-[var(--accent-text)]">{inProgress ? "Will be paid" : "Paid"} {prettyDate(per.payDate)}</div>
        </div>
        <Link href={`?p=${per.next}`} className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-2xl font-bold hover:bg-[var(--surface-2)]" aria-label="Later period">›</Link>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-[var(--border)] bg-[linear-gradient(135deg,color-mix(in_srgb,var(--accent)_22%,var(--surface)),var(--surface))] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-3 text-center">
          <Big n={money(crewTotal)} t="can crew earned" />
          <Big n={money(knTotal)} t="door knockers earned" />
          <Big n={money(left)} t="still to pay" accent />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <section className="space-y-3">
          <div className="text-center"><h2 className="h2 inline-flex items-center gap-2"><Icon name="truck" size={18} className="text-[var(--muted)]" />Can crew</h2><div className="text-sm text-[var(--muted)]">{crewShown.length} people</div></div>
          {crewShown.map(({ u, earned, paid, paidOn, rate, stats }) => (
            <PayCard key={u.id} owner={u.role === "owner"} id={u.id} name={u.name} avatar={u.avatar} method={u.payout_method} handle={u.payout_handle}
              badge={PAY_STYLE[u.pay_type] || { label: "No pay set", tone: "bg-[var(--surface-2)] text-[var(--muted)] ring-[var(--border)]" }} rate={rate}
              earned={earned} paid={paid} paidOn={paidOn} kind="pay" note={`${short(per.from)} – ${short(per.to)} pay ${per.tag}`} inProgress={inProgress}>
              <div className="grid grid-cols-4 gap-1.5">
                {stats.map((x) => (
                  <div key={x.t} className="rounded-xl bg-[var(--surface-2,rgba(0,0,0,.04))] px-2 py-1.5 text-center">
                    <div className={`text-lg font-bold num ${x.warn ? "text-amber-600" : ""}`}>{x.n}</div>
                    <div className="text-[10px] leading-tight text-[var(--muted)]">{x.t}</div>
                  </div>
                ))}
              </div>
            </PayCard>
          ))}
          {crewShown.length === 0 && <p className="card muted">No can crew yet.</p>}
        </section>

        <section className="space-y-3">
          <div className="text-center"><h2 className="h2 inline-flex items-center gap-2"><Icon name="door" size={18} className="text-[var(--muted)]" />Door knockers</h2><div className="text-sm text-[var(--muted)]">{knShown.length} people</div></div>
          {knShown.map(({ k, plan, mine, staying, earned, paid, paidOn }) => (
            <PayCard key={k.id} owner={k.role === "owner"} id={k.id} name={k.name} avatar={k.avatar} method={k.payout_method} handle={k.payout_handle}
              badge={plan.monthly ? PAY_STYLE.royalty : PAY_STYLE.signup} rate={plan.label}
              earned={earned} paid={paid} paidOn={paidOn} kind="royalty" note={`${short(per.from)} – ${short(per.to)} new customers ${per.tag}`} inProgress={inProgress}>
              <div className="rounded-xl bg-[var(--surface-2,rgba(0,0,0,.04))] px-3 py-2">
                <div className="flex items-baseline justify-between"><span className="text-sm"><b className="text-lg num">{mine.filter((m) => m.status !== "cancelled").length}</b> new customers</span>{mine.some((m) => m.status === "cancelled") && <span className="text-xs text-red-600">{mine.filter((m) => m.status === "cancelled").length} cancelled (not paid)</span>}</div>
                {plan.monthly > 0 && <div className="text-xs text-[var(--muted)]"><b className="text-[var(--text)]">{staying}</b> earlier customers still active × {money(plan.monthly)}</div>}
                {mine.length > 0 ? (
                  <ul className="mt-1 space-y-0.5 text-xs text-[var(--text-2)]">
                    {mine.slice(0, 5).map((m) => <li key={m.id} className={`flex justify-between gap-2 ${m.status === "cancelled" ? "line-through opacity-60" : ""}`}><span className="truncate">{m.address.split(",")[0]}</span><span className="shrink-0 text-[var(--muted)]">{short(m.start)}</span></li>)}
                    {mine.length > 5 && <li className="text-[var(--muted)]">+ {mine.length - 5} more</li>}
                  </ul>
                ) : <div className="text-xs text-[var(--muted)]">No new customers this period.</div>}
              </div>
            </PayCard>
          ))}
          {knShown.length === 0 && <p className="card muted">No door knockers yet.</p>}
        </section>
      </div>
    </div>
  );
}

function Big({ n, t, accent }: { n: string; t: string; accent?: boolean }) {
  return <div><div className={`text-2xl font-bold num ${accent ? "text-[var(--accent-text)]" : ""}`}>{n}</div><div className="text-xs text-[var(--muted)]">{t}</div></div>;
}

function PayCard({ owner = false, id, name, avatar, method, handle, badge, rate, earned, paid, paidOn, kind, note, inProgress, children }: {
  owner?: boolean; id: number; name: string; avatar: string | null; method: string | null; handle: string | null; badge: { label: string; tone: string }; rate: string;
  earned: number; paid: number; paidOn?: string; kind: "pay" | "royalty"; note: string; inProgress: boolean; children: React.ReactNode;
}) {
  const owed = Math.max(0, Math.round((earned - paid) * 100) / 100);
  const status = earned === 0 ? { t: "Nothing earned", c: "bg-[var(--surface-2)] text-[var(--muted)]" } : owed === 0 ? { t: paidOn ? `Paid ${short(paidOn)}` : "Paid", c: "bg-emerald-500/15 text-emerald-700" } : inProgress ? { t: "Still earning", c: "bg-sky-500/15 text-sky-700" } : { t: "Owed", c: "bg-amber-400/25 text-amber-800" };
  return (
    <article className={`card relative space-y-3 overflow-hidden border-l-4 ${owed > 0 && !inProgress ? "border-l-amber-400" : earned > 0 && owed === 0 ? "border-l-emerald-500" : "border-l-[var(--border)]"}`}>
      <div className="flex items-start gap-3">
        <Avatar name={name} src={avatar} className="h-12 w-12 bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Link href={`/owner/people/${id}`} className="truncate font-semibold hover:underline">{name}</Link>
            {owner && <span className="rounded-full bg-[var(--text)] px-2 py-0.5 text-[11px] font-semibold text-[var(--surface)]">Owner</span>}
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${badge.tone}`}>{badge.label}</span>
          </div>
          <div className="text-sm font-medium text-[var(--text-2)]">{rate}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--muted)]">
            <Icon name="dollar" size={13} />
            {method ? <span><b className="text-[var(--text)]">{method}</b>{handle ? ` · ${handle}` : ""}</span> : <span className="text-amber-600">No payment method yet</span>}
          </div>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold num">{money(earned)}</div>
          <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.c}`}>{status.t}</span>
        </div>
      </div>
      {children}
      {owed > 0 && (
        <MarkPaidForm userId={id} name={name} kind={kind} note={note} paidOn={todayISO()} owed={owed} />
      )}
    </article>
  );
}
