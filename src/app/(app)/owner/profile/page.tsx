import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import Icon from "@/components/Icon";
import AvatarForm from "@/components/AvatarForm";
import PasswordForm from "@/components/PasswordForm";
import { CardTitle } from "@/components/ProfileHeader";
import MyInfoForm from "./MyInfoForm";

export const dynamic = "force-dynamic";

/** Owner portal: your own profile (picture, contact, how you get paid, ownership, password). */
export default async function OwnerProfile() {
  const me = await requireOwner();
  const sql = await db();
  const [x] = await sql<{ email: string | null; equity_pct: number | null }[]>`select email, equity_pct::float from users where id = ${me.id}`;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div><h1 className="h1">Profile</h1><p className="muted">Your picture, contact info and sign-in.</p></div>
      <AvatarForm name={me.name} current={me.avatar ?? null} />
      <MyInfoForm name={me.name} phone={me.phone ?? ""} email={x?.email ?? ""} method={me.payout_method ?? ""} handle={me.payout_handle ?? ""} />
      <div className="card space-y-3">
        <CardTitle icon="users">Sign-in and ownership</CardTitle>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5"><div className="text-xs text-[var(--muted)]">Username</div><div className="font-mono text-sm font-semibold">{me.username}</div></div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5"><div className="text-xs text-[var(--muted)]">Ownership</div><div className="text-sm font-semibold">{x?.equity_pct != null ? `${x.equity_pct}%` : "Not set"}</div></div>
        </div>
        <p className="flex items-center gap-1 text-xs text-[var(--muted)]"><Icon name="lock" size={13} />Username and ownership are changed on the Employees page.</p>
      </div>
      <PasswordForm />
    </div>
  );
}
