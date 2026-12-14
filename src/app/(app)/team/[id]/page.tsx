import Link from "next/link";
import Icon from "@/components/Icon";
import { notFound } from "next/navigation";
import { isOwnerSide, requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { payroll } from "@/lib/pay";
import { royaltiesFor, statsPeriods } from "@/lib/knocking";
import { money, prettyDate, startOfMonth, startOfWeek, todayISO } from "@/lib/util";
import EmployeeForm from "@/components/EmployeeForm";
import EmployeeHistory from "@/components/EmployeeHistory";
import { addPayout, setEmployeeActive } from "../../../actions";

export default async function EmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const me = await requireOwner();
  const { id } = await params;
  const { saved } = await searchParams;
  const sql = await db();
  const [u] = await sql`select id, name, username, phone, role, pay_type, hourly_rate, per_can_rate, active, royalty_monthly, knock_first, knock_goal from users where id=${Number(id)}`;
  if (!u) notFound();
  const zones = await sql<{ id: number; name: string; color: string; flat_rate: number; assigned: boolean; override: number | null }[]>`
    select z.id, z.name, z.color, z.flat_rate, ez.user_id is not null as assigned, ez.flat_rate as override
    from zones z left join employee_zones ez on ez.zone_id = z.id and ez.user_id = ${u.id} order by z.name`;
  const today = todayISO();
  const [week] = await payroll(startOfWeek(today), today, u.id);
  const [month] = await payroll(startOfMonth(today), today, u.id);
  const [all] = await payroll("2000-01-01", today, u.id);
  const payouts = await sql`select * from payouts where user_id=${u.id} order by paid_on desc limit 20`;
  const owed = (all?.earned || 0) - (all?.paidOut || 0);
  const knocks = u.role !== "employee" ? await statsPeriods(u.id) : null;
  const roy = u.role !== "employee" && Number(u.royalty_monthly) > 0 ? await royaltiesFor(u.id, Number(u.royalty_monthly)) : null;

  return (
    <div className="space-y-4">
      <Link href={(await isOwnerSide()) ? "/owner/people" : "/team"} className="back-link"><Icon name="arrowLeft" size={15} />{(await isOwnerSide()) ? "Employees" : "Team"}</Link>
      {(await isOwnerSide()) ? <EmployeeHistory userId={u.id} /> : <h1 className="h1">{u.name}</h1>}
      {saved && <div className="animate-slide-down rounded-xl border border-green-200 bg-green-50 text-green-800 px-4 py-3 text-sm font-medium">Saved</div>}

      {knocks && knocks.all.doors > 0 && (
        <div className="card">
          <h2 className="h2">Door knocking</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 text-center">
            {([["Today", knocks.day], ["This week", knocks.week], ["This month", knocks.month], ["All time", knocks.all]] as const).map(([l, k]) => (
              <div key={l} className="stat-tile p-3"><div className="text-xs text-[var(--muted)]">{l}</div><div className="text-xl font-bold num">{k.signups}</div><div className="text-xs text-[var(--muted)]">signed · {k.doors} doors</div></div>
            ))}
          </div>
          {roy && <p className="muted mt-3 text-center">{roy.active} active customers signed · earns {money(roy.monthly)}/mo in royalties · {money(roy.owed)} owed now</p>}
        </div>
      )}

      {u.pay_type !== "none" && (
        <div className="card">
          <h2 className="h2">Pay</h2>
          <div className="grid grid-cols-3 text-center mt-3">
            <div><div className="text-xl font-bold">{money(week?.earned)}</div><div className="muted">this week</div></div>
            <div><div className="text-xl font-bold">{money(month?.earned)}</div><div className="muted">this month</div></div>
            <div><div className={`text-xl font-bold ${owed > 0 ? "text-amber-600" : "text-green-700"}`}>{money(owed)}</div><div className="muted">still owed</div></div>
          </div>
          <p className="muted mt-2 text-center">
            This month: {month?.houses || 0} houses • {month?.hours || 0} hrs{u.pay_type === "flat_zone" ? ` • ${money(month?.zoneWeekly)}/wk in zones` : ""}
          </p>
          <form action={addPayout} className="grid grid-cols-2 gap-2 mt-3">
            <input type="hidden" name="user_id" value={u.id} />
            <input name="amount" inputMode="decimal" className="input" placeholder="Amount paid $" defaultValue={owed > 0 ? owed.toFixed(2) : ""} required />
            <input name="paid_on" type="date" className="input" defaultValue={today} />
            <input name="note" className="input col-span-2" placeholder="Note (e.g. Venmo)" />
            <button className="btn-secondary col-span-2 py-2">Record that I paid them</button>
          </form>
          {payouts.length > 0 && (
            <ul className="divide-y mt-3">
              {payouts.map((p) => (
                <li key={p.id} className="flex justify-between py-2 text-sm"><span>{prettyDate(p.paid_on)}{p.note ? ` • ${p.note}` : ""}</span><span className="font-medium">{money(p.amount)}</span></li>
              ))}
            </ul>
          )}
        </div>
      )}

      {(await isOwnerSide()) && <h2 className="h2 pt-2">Edit their info and pay</h2>}
      <EmployeeForm emp={u as never} zones={zones} isSelf={u.id === me.id} />

      {u.id !== me.id && (
        <form action={setEmployeeActive}>
          <input type="hidden" name="id" value={u.id} />
          <input type="hidden" name="active" value={u.active ? "0" : "1"} />
          <button className={u.active ? "btn-danger w-full" : "btn-secondary w-full"}>{u.active ? "Deactivate (they can't log in)" : "Reactivate"}</button>
        </form>
      )}
    </div>
  );
}
