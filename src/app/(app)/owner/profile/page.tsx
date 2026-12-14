import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import Icon from "@/components/Icon";
import AvatarForm from "@/components/AvatarForm";
import PasswordForm from "@/components/PasswordForm";
import { CardTitle } from "@/components/ProfileHeader";
import MyInfoForm from "./MyInfoForm";
import PlansForm from "./PlansForm";

export const metadata = { title: "Profile" };
export const dynamic = "force-dynamic";

/** Owner portal: your own profile (picture, contact, how you get paid, ownership, password). */
export default async function OwnerProfile() {
  const me = await requireOwner();
  const sql = await db();
  const [x] = await sql<{ email: string | null; equity_pct: number | null; knock_first: number | null }[]>`select email, equity_pct::float, knock_first::float from users where id = ${me.id}`;
  const [rp] = await sql<{ value: string }[]>`select value from settings where key = 'zone_run_pay'`;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div><h1 className="h1">Profile</h1><p className="muted">Your picture, contact info and sign-in.</p></div>
      <AvatarForm name={me.name} current={me.avatar ?? null} />
      <MyInfoForm name={me.name} phone={me.phone ?? ""} email={x?.email ?? ""} method={me.payout_method ?? ""} handle={me.payout_handle ?? ""} />
      <PlansForm pay_type={me.pay_type} hourly_rate={Number(me.hourly_rate) || 0} per_can_rate={Number(me.per_can_rate) || 0} knock_first={x?.knock_first ?? null} royalty_monthly={Number(me.royalty_monthly) || 0} runPay={rp && rp.value !== "" ? Number(rp.value) : 20} />
      <div className="card space-y-3">
        <CardTitle icon="users">Sign-in and ownership</CardTitle>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5"><div className="text-xs text-[var(--muted)]">Username</div><div className="font-mono text-sm font-semibold">{me.username}</div></div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5"><div className="text-xs text-[var(--muted)]">Ownership</div><div className="text-sm font-semibold">{x?.equity_pct != null ? `${x.equity_pct}%` : "Not set"}</div></div>
        </div>
        <p className="flex items-center gap-1 text-xs text-[var(--muted)]"><Icon name="lock" size={13} />Only you can see your ownership %. Usernames are changed on the Employees page.</p>
      </div>
      <PasswordForm />
    </div>
  );
}
