import Icon from "@/components/Icon";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PAY_TYPE_LABEL, payroll } from "@/lib/pay";
import { TZ, money, prettyDate, startOfMonth, startOfWeek, todayISO } from "@/lib/util";
import { clock } from "../../../actions";
import RoyaltyDetail from "@/components/RoyaltyDetail";
import Link from "next/link";

export default async function Payouts() {
  const me = await requireUser();
  const sql = await db();
  const today = todayISO();
  const [week] = await payroll(startOfWeek(today), today, me.id);
  const [month] = await payroll(startOfMonth(today), today, me.id);
  const [all] = await payroll("2000-01-01", today, me.id);
  const zones = await sql<{ name: string; color: string; rate: number }[]>`
    select z.name, z.color, coalesce(ez.flat_rate, z.flat_rate)::float as rate from employee_zones ez join zones z on z.id = ez.zone_id where ez.user_id = ${me.id} order by z.name`;
  const shifts = await sql<{ id: number; start_at: Date; end_at: Date | null }[]>`select id, start_at, end_at from time_entries where user_id=${me.id} order by start_at desc limit 10`;
  const open = shifts.find((s) => !s.end_at);
  const t = (d: Date) => new Date(d).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
  const rate = me.pay_type === "hourly" ? `${money(me.hourly_rate)}/hour` : me.pay_type === "per_can" ? `${money(me.per_can_rate)} per can` : me.pay_type === "flat_zone" ? "a flat weekly rate per zone" : "";

  const owner = me.role === "owner";
  const payCard = me.pay_type !== "none" && (
    <div className="card">
      <h2 className="h2">My pay</h2>
      <p className="muted">{PAY_TYPE_LABEL[me.pay_type]}: {rate}</p>
      <div className="grid grid-cols-3 text-center mt-3">
        <div><div className="text-xl font-bold">{money(week?.earned)}</div><div className="muted">this week</div></div>
        <div><div className="text-xl font-bold">{money(month?.earned)}</div><div className="muted">this month</div></div>
        <div><div className="text-xl font-bold text-green-700">{money((all?.earned || 0) - (all?.paidOut || 0))}</div><div className="muted">owed to me</div></div>
      </div>
      <p className="muted text-center mt-2">This week: {week?.cans || 0} cans • {week?.hours || 0} hours</p>
    </div>
  );
  const clockCard = me.pay_type === "hourly" && (
    <div className="card space-y-3">
      <form action={clock} className="flex items-center justify-between">
        <div className="font-semibold">{open ? `On the clock since ${t(open.start_at)}` : "Off the clock"}</div>
        <input type="hidden" name="dir" value={open ? "out" : "in"} />
        <button className={open ? "btn-danger" : "btn-primary"}>{open ? "Clock out" : "Clock in"}</button>
      </form>
      <ul className="divide-y text-sm">
        {shifts.map((s) => (
          <li key={s.id} className="flex justify-between py-2">
            <span>{prettyDate(new Date(s.start_at).toLocaleDateString("en-CA", { timeZone: TZ }))}</span>
            <span>{t(s.start_at)} – {s.end_at ? t(s.end_at) : "now"}</span>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="md:hidden"><Link href="/profile" className="back-link"><Icon name="arrowLeft" size={15} />Profile</Link></div>
      <h1 className="h1">Payouts</h1>
      {me.role === "knocker" ? <RoyaltyDetail userId={me.id} self /> : (
        <>
          {payCard || <div className="card"><p className="muted">{owner ? "You don't have pay set up for yourself." : "No pay is set up for you yet. Ask an owner."}</p></div>}
          {clockCard}
          {!owner && (
            <div className="card">
              <h2 className="h2">My zones</h2>
              {zones.length === 0 ? <p className="muted">You haven&apos;t been assigned a zone yet.</p> : (
                <ul className="mt-2 space-y-1">
                  {zones.map((z) => (
                    <li key={z.name} className="flex justify-between"><span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: z.color }} />{z.name}</span>{me.pay_type === "flat_zone" && <span>{money(z.rate)}/wk</span>}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {owner && (
            <Link href="/money" className="card flex items-center justify-between font-medium">
              <span>Royalties owed to knockers</span><span className="text-[var(--accent-text)]">Open →</span>
            </Link>
          )}
        </>
      )}
    </div>
  );
}
