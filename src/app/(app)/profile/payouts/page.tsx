import { redirect } from "next/navigation";
import Icon from "@/components/Icon";
import { isCrewSide, isOwnerView, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PAY_TYPE_LABEL, payroll } from "@/lib/pay";
import { TZ, money, prettyDate, startOfMonth, startOfWeek, todayISO } from "@/lib/util";
import { clock } from "../../../actions";
import RoyaltyDetail from "@/components/RoyaltyDetail";
import ProfileHeader, { CardTitle } from "@/components/ProfileHeader";
import Link from "next/link";

export const metadata = { title: "My payouts" };

export default async function Payouts() {
  const me = await requireUser();
  const crewSide = me.role === "employee" || (await isCrewSide());
  const ownerView = await isOwnerView();
  // Owners get no pay or royalty here; their numbers live on the owner portal.
  if (ownerView) redirect(crewSide ? "/crew/profile/stats" : "/profile/stats");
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
  const rate = me.pay_type === "hourly" ? `${money(me.hourly_rate)}/hour` : me.pay_type === "per_can" ? `${money(me.per_can_rate)} per house` : me.pay_type === "flat_zone" ? "a flat weekly rate per zone" : me.pay_type === "per_zone" ? "a set amount per zone run" : "";

  const owner = me.role === "owner";
  const payCard = me.pay_type !== "none" && (
    <>
      <div className="card hero-card relative overflow-hidden">
        <div className="absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10" aria-hidden />
        <div className="relative">
          <div className="text-sm font-medium text-white/80">Owed to you</div>
          <div className="mt-1 text-4xl sm:text-5xl font-bold tracking-tight num">{money((all?.earned || 0) - (all?.paidOut || 0))}</div>
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-sm font-medium">{PAY_TYPE_LABEL[me.pay_type]}: {rate}</div>
        </div>
      </div>
      {me.role === "employee" && (
        <div className="card space-y-3">
          <CardTitle icon="dollar">This week&apos;s math</CardTitle>
          <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-2 text-center">
            {me.pay_type === "per_can" ? (<>
              <Eq n={String(week?.houses || 0)} l="houses done" /><span className="text-[var(--muted)]">×</span><Eq n={money(me.per_can_rate)} l="per house" />
            </>) : me.pay_type === "hourly" ? (<>
              <Eq n={String(week?.hours || 0)} l="hours" /><span className="text-[var(--muted)]">×</span><Eq n={money(me.hourly_rate)} l="per hour" />
            </>) : (<>
              <Eq n={money(zones.reduce((a, z) => a + z.rate, 0))} l="per week" /><span className="text-[var(--muted)]">÷</span><Eq n="7" l="days, so far" />
            </>)}
            <span className="text-[var(--muted)]">=</span>
            <div className="rounded-2xl bg-[var(--accent-soft)] p-3"><div className="text-xl font-bold num text-[var(--accent-text)]">{money(week?.earned)}</div><div className="text-xs text-[var(--muted)]">this week</div></div>
          </div>
          {me.pay_type === "per_can" && <p className="text-xs text-[var(--muted)]">Only stops marked Done count. Skipped stops aren&apos;t paid.</p>}
        </div>
      )}
      <div className="card space-y-3">
        <CardTitle icon="bars">Earnings</CardTitle>
        <div className="grid grid-cols-2 gap-2">
          <div className="stat-tile p-3"><div className="text-xs text-[var(--muted)]">This week</div><div className="text-2xl font-bold num">{money(week?.earned)}</div></div>
          <div className="stat-tile p-3"><div className="text-xs text-[var(--muted)]">This month</div><div className="text-2xl font-bold num">{money(month?.earned)}</div></div>
        </div>
        <p className="text-sm text-[var(--muted)]">This week: <span className="font-medium text-[var(--text-2)]">{week?.houses || 0} houses</span> · <span className="font-medium text-[var(--text-2)]">{week?.hours || 0} hours</span></p>
      </div>
    </>
  );
  const clockCard = me.pay_type === "hourly" && (
    <div className="card space-y-3">
      <CardTitle icon="clock">Time clock</CardTitle>
      <form action={clock} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
        <div className="flex items-center gap-2 font-semibold"><span className={`h-2.5 w-2.5 rounded-full ${open ? "bg-green-500 animate-pulse" : "bg-gray-400"}`} />{open ? `On the clock since ${t(open.start_at)}` : "Off the clock"}</div>
        <input type="hidden" name="dir" value={open ? "out" : "in"} />
        <button className={open ? "btn-danger" : "btn-primary"}>{open ? "Clock out" : "Clock in"}</button>
      </form>
      <ul className="divide-y divide-[var(--border)] text-sm">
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
    <div className="space-y-4 max-w-2xl stagger">
      <ProfileHeader crew={crewSide} me={me} icon="dollar" title="Payouts" sub={me.role === "knocker" ? "What you've earned and when it's paid." : "Your pay, hours and zones."} />
      {me.role === "knocker" ? <RoyaltyDetail userId={me.id} self /> : (
        <>
          {payCard || <div className="card"><p className="muted">{owner ? "You don't have pay set up for yourself." : "No pay is set up for you yet. Ask an owner."}</p></div>}
          {clockCard}
          {!owner && (
            <div className="card">
              <CardTitle icon="map">My zones</CardTitle>
              {zones.length === 0 ? <p className="muted">You haven&apos;t been assigned a zone yet.</p> : (
                <ul className="mt-3 space-y-1.5">
                  {zones.map((z) => (
                    <li key={z.name} className="flex justify-between rounded-xl bg-[var(--surface-2)] px-3 py-2"><span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: z.color }} />{z.name}</span>{me.pay_type === "flat_zone" && <span>{money(z.rate)}/wk</span>}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {owner && (
            <Link href="/money" className="card flex items-center justify-between font-medium hover:bg-[var(--surface-2)]">
              <span className="flex items-center gap-2"><Icon name="users" size={17} className="text-[var(--muted)]" />Royalties owed to knockers</span><Icon name="chevronRight" size={16} className="text-[var(--muted)]" />
            </Link>
          )}
        </>
      )}
    </div>
  );
}

function Eq({ n, l }: { n: string; l: string }) {
  return (
    <div className="stat-tile p-3">
      <div className="text-xl font-bold num">{n}</div>
      <div className="text-xs text-[var(--muted)]">{l}</div>
    </div>
  );
}
