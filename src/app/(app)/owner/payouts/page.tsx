import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { royaltiesFor } from "@/lib/knocking";
import { PAY_TYPE_LABEL, payroll } from "@/lib/pay";
import { ownerSettings } from "@/lib/owner";
import { money, prettyDate, startOfWeek, todayISO } from "@/lib/util";
import { addPayout } from "@/app/actions";
import Icon from "@/components/Icon";

export const dynamic = "force-dynamic";

function nextDay(day: number, today: string) {
  const [y, m, d] = today.split("-").map(Number);
  const t = d <= day ? new Date(Date.UTC(y, m - 1, day)) : new Date(Date.UTC(y, m, day));
  return t.toISOString().slice(0, 10);
}

/** What's owed to whom: knocker royalties (paid on the payout day) and crew pay, with "Mark paid" and history. */
export default async function Payouts() {
  await requireOwner();
  const sql = await db();
  const today = todayISO();
  const st = await ownerSettings();
  const payday = nextDay(st.payout_day, today);
  const knockers = await sql<{ id: number; name: string; royalty_monthly: number; payout_method: string | null; payout_handle: string | null }[]>`
    select id, name, royalty_monthly, payout_method, payout_handle from users
    where active and role <> 'employee' and royalty_monthly > 0 order by name`;
  const roy = await Promise.all(knockers.map(async (k) => ({ k, r: await royaltiesFor(k.id, Number(k.royalty_monthly)) })));
  const crewUsers = await sql<{ id: number; payout_method: string | null; payout_handle: string | null; pay_type: string; hourly_rate: number; per_can_rate: number }[]>`
    select id, payout_method, payout_handle, pay_type, hourly_rate, per_can_rate from users where active and role = 'employee' and pay_type <> 'none'`;
  const [week, all] = await Promise.all([payroll(startOfWeek(today), today), payroll("2000-01-01", today)]);
  const crew = crewUsers.map((u) => {
    const a = all.find((x) => x.user_id === u.id);
    const w = week.find((x) => x.user_id === u.id);
    return { u, name: a?.name || "", week: w, owed: (a?.earned || 0) - (a?.paidOut || 0) };
  });
  const history = await sql<{ id: number; name: string | null; amount: number; paid_on: string; note: string | null; kind: string }[]>`
    select p.id, u.name, p.amount, p.paid_on, p.note, p.kind from payouts p left join users u on u.id = p.user_id order by p.paid_on desc, p.id desc limit 25`;
  const [{ paid_month }] = await sql<{ paid_month: number }[]>`select coalesce(sum(amount),0)::float as paid_month from payouts where paid_on >= ${today.slice(0, 8) + "01"}`;
  const royOwed = roy.reduce((a, x) => a + Math.max(0, x.r.owed), 0);
  const crewOwed = crew.reduce((a, x) => a + Math.max(0, x.owed), 0);

  return (
    <div className="space-y-5">
      <div><h1 className="h1">Payouts</h1><p className="muted">Who you owe and how much. Tap Mark paid after you send the money.</p></div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="card"><div className="text-xs text-[var(--muted)]">Royalties owed</div><div className="text-3xl font-bold num text-[var(--accent-text)]">{money(royOwed)}</div><div className="text-xs text-[var(--muted)]">due {prettyDate(payday)} (the {st.payout_day}th)</div></div>
        <div className="card"><div className="text-xs text-[var(--muted)]">Crew pay owed</div><div className="text-3xl font-bold num">{money(crewOwed)}</div><div className="text-xs text-[var(--muted)]">earned and not paid yet</div></div>
        <div className="card"><div className="text-xs text-[var(--muted)]">Paid this month</div><div className="text-3xl font-bold num">{money(paid_month)}</div><div className="text-xs text-[var(--muted)]">all payouts</div></div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
      <section className="space-y-3">
        <h2 className="h2">Can crew</h2><p className="-mt-2 text-sm text-[var(--muted)]">Pay earned from runs, cans or hours.</p>
        {crew.length === 0 && <p className="card muted">No paid crew yet.</p>}
        <div className="grid gap-3">
          {crew.map(({ u, name, week: w, owed }) => (
            <div key={u.id} className="card space-y-3">
              <div className="flex items-baseline justify-between gap-2"><Link href={`/owner/people/${u.id}`} className="font-semibold hover:underline">{name}</Link><span className={`text-2xl font-bold num ${owed > 0 ? "text-amber-600" : "text-[var(--accent-text)]"}`}>{money(Math.max(0, owed))}</span></div>
              <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-3 py-2 text-sm num">
                {PAY_TYPE_LABEL[u.pay_type]}: {u.pay_type === "per_can" ? `${w?.cans || 0} cans × ${money(u.per_can_rate)}` : u.pay_type === "hourly" ? `${w?.hours || 0} hrs × ${money(u.hourly_rate)}` : `zones ${money(w?.zoneWeekly)}/wk`} = <b>{money(w?.earned)}</b> this week
              </div>
              <Handle m={u.payout_method} h={u.payout_handle} />
              <PayForm userId={u.id} kind="pay" owed={owed} today={today} />
            </div>
          ))}
        </div>
        <div className="card space-y-2">
          <h3 className="font-semibold">History</h3>
          <ul className="divide-y divide-[var(--border)]">
            {history.filter((h) => h.kind !== "royalty").map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0"><span className="font-medium">{h.name || "Someone"}</span> <span className="text-[var(--muted)]">· {prettyDate(h.paid_on)}{h.note ? ` · ${h.note}` : ""}</span></span>
                <span className="font-semibold num">{money(h.amount)}</span>
              </li>
            ))}
            {!history.some((h) => h.kind !== "royalty") && <li className="py-4 text-center muted">No crew payouts yet.</li>}
          </ul>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="h2">Door knockers</h2><p className="-mt-2 text-sm text-[var(--muted)]">Royalties, paid on the {st.payout_day}th.</p>
        {roy.length === 0 && <p className="card muted">No one earns a royalty yet. Set one on their People page.</p>}
        <div className="grid gap-3">
          {roy.map(({ k, r }) => (
            <div key={k.id} className="card space-y-3">
              <div className="flex items-baseline justify-between gap-2"><Link href={`/owner/people/${k.id}`} className="font-semibold hover:underline">{k.name}</Link><span className="text-2xl font-bold num text-[var(--accent-text)]">{money(Math.max(0, r.owed))}</span></div>
              <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-3 py-2 text-sm num">
                {r.active} active customers × {money(k.royalty_monthly)} = <b>{money(r.monthly)}/mo</b>
                <div className="text-xs text-[var(--muted)] mt-0.5">Earned so far {money(r.earned)} − paid {money(r.paid)} = {r.owed < 0 ? `paid ${money(-r.owed)} ahead` : `owed ${money(r.owed)}`}</div>
              </div>
              <Handle m={k.payout_method} h={k.payout_handle} />
              <PayForm userId={k.id} kind="royalty" owed={r.owed} today={today} />
            </div>
          ))}
        </div>
        <div className="card space-y-2">
          <h3 className="font-semibold">History</h3>
          <ul className="divide-y divide-[var(--border)]">
            {history.filter((h) => h.kind === "royalty").map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0"><span className="font-medium">{h.name || "Someone"}</span> <span className="text-[var(--muted)]">· {prettyDate(h.paid_on)}{h.note ? ` · ${h.note}` : ""}</span></span>
                <span className="font-semibold num">{money(h.amount)}</span>
              </li>
            ))}
            {!history.some((h) => h.kind === "royalty") && <li className="py-4 text-center muted">No royalty payouts yet.</li>}
          </ul>
        </div>
      </section>

      </div>
    </div>
  );
}

function Handle({ m, h }: { m: string | null; h: string | null }) {
  return <div className="flex items-center gap-2 text-sm text-[var(--text-2)]"><Icon name="dollar" size={15} className="text-[var(--muted)]" />{m ? <>Pay on <b>{m}</b>{h ? ` · ${h}` : ""}</> : <span className="text-[var(--muted)]">No payout handle yet. They add it on their Profile.</span>}</div>;
}

function PayForm({ userId, kind, owed, today }: { userId: number; kind: "royalty" | "pay"; owed: number; today: string }) {
  return (
    <form action={addPayout} className="flex gap-2">
      <input type="hidden" name="user_id" value={userId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="paid_on" value={today} />
      <input name="amount" inputMode="decimal" aria-label="Amount paid" className="input py-2" placeholder="Amount $" defaultValue={owed > 0 ? owed.toFixed(2) : ""} required />
      <button className="btn-primary py-2 shrink-0"><Icon name="check" size={16} />Mark paid</button>
    </form>
  );
}
