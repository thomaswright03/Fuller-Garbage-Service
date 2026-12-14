import Link from "next/link";
import Icon from "@/components/Icon";
import { notFound } from "next/navigation";
import { isOwnerSide, requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { royaltiesFor, statsPeriods } from "@/lib/knocking";
import { money } from "@/lib/util";
import EmployeeForm from "@/components/EmployeeForm";
import EmployeeHistory from "@/components/EmployeeHistory";
import PinUnlock from "@/components/PinUnlock";
import { editUnlocked, pinOn } from "@/lib/pin";
import { addOtherJob, setEmployeeActive } from "../../../actions";

export const metadata = { title: "Employee" };

export default async function EmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const me = await requireOwner();
  const { id } = await params;
  const { saved } = await searchParams;
  const sql = await db();
  const [u] = await sql`select id, name, first_name, last_name, username, phone, email, payout_method, payout_handle, to_char(coalesce(hired_on, created_at::date), 'YYYY-MM-DD') as hired_on, role, twin_id, pay_type, hourly_rate, per_can_rate, active, royalty_monthly, knock_first, knock_goal from users where id=${Number(id)}`;
  if (!u) notFound();
  const zones = await sql<{ id: number; name: string; color: string; flat_rate: number; assigned: boolean; override: number | null }[]>`
    select z.id, z.name, z.color, z.flat_rate, ez.user_id is not null as assigned, ez.flat_rate as override
    from zones z left join employee_zones ez on ez.zone_id = z.id and ez.user_id = ${u.id} order by z.name`;
  const [twin] = u.twin_id ? await sql<{ id: number; role: string }[]>`select id, role from users where id = ${u.twin_id}` : [];
  const unlocked = await editUnlocked(me.id);
  const first = String(u.name).split(" ")[0];
  const base = (await isOwnerSide()) ? "/owner/people" : "/team";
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

      {u.role !== "owner" && (
        <div className="card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="h2">{u.role === "employee" ? "Can crew profile" : "Door knocker profile"}</h2>
              <p className="muted">
                {twin
                  ? `${first} also has a ${twin.role === "employee" ? "can crew" : "door knocker"} profile. Same username and password, one on each sign-in page.`
                  : `Does ${first} also ${u.role === "employee" ? "knock doors" : "haul cans"}? Add that job and the same username and password will work on the ${u.role === "employee" ? "door knocker" : "can crew"} sign-in page too.`}
              </p>
            </div>
            {twin ? (
              <Link href={`${base}/${twin.id}`} className="btn-secondary py-2">Open their {twin.role === "employee" ? "can crew" : "door knocker"} profile</Link>
            ) : (
              <form action={addOtherJob}>
                <input type="hidden" name="id" value={u.id} />
                <button className="btn-secondary py-2"><Icon name="plus" size={16} />Add {u.role === "employee" ? "door knocker" : "can crew"} job</button>
              </form>
            )}
          </div>
        </div>
      )}

      {u.pay_type !== "none" && (
        <Link href={(await isOwnerSide()) ? "/owner/payouts" : "/money"} className="card flex items-center justify-between gap-3 hover:border-[var(--border-strong)] transition-colors">
          <div><h2 className="h2">Pay</h2><p className="muted">What {first} is owed and paying them is all in Payouts.</p></div>
          <span className="text-sm font-semibold text-[var(--accent-text)] whitespace-nowrap">Open Payouts ›</span>
        </Link>
      )}

      <h2 className="h2 pt-2">Edit {first}&apos;s details</h2>
      {!unlocked ? <PinUnlock what={`${first}'s details`} /> : (
        <>
          {pinOn() && <p className="flex items-center gap-2 text-xs text-[var(--muted)]"><Icon name="lock" size={13} />Unlocked with the owner PIN. It locks again by itself after 15 minutes.</p>}
          <EmployeeForm emp={u as never} zones={zones} isSelf={u.id === me.id} />
          {u.id !== me.id && (
            <form action={setEmployeeActive}>
              <input type="hidden" name="id" value={u.id} />
              <input type="hidden" name="active" value={u.active ? "0" : "1"} />
              <button className={u.active ? "btn-danger w-full" : "btn-secondary w-full"}>{u.active ? `Deactivate ${first} (they can no longer sign in)` : `Reactivate ${first}`}</button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
