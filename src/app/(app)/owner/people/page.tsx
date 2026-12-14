import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { PAY_TYPE_LABEL, knockPlan } from "@/lib/pay";
import InviteRow from "@/components/InviteRow";
import { money, startOfMonth, todayISO } from "@/lib/util";
import Avatar from "@/components/Avatar";
import Icon from "@/components/Icon";

export const dynamic = "force-dynamic";

const TABS = [["", "Everyone"], ["employee", "Can crew"], ["knocker", "Door knockers"], ["owner", "Owners"]] as const;
const ROLE: Record<string, { label: string; look: string }> = {
  owner: { label: "Owner", look: "bg-[var(--text)] text-[var(--surface)]" },
  knocker: { label: "Door knocker", look: "bg-amber-100 text-amber-800" },
  employee: { label: "Can crew", look: "bg-[var(--accent-soft)] text-[var(--accent-text)]" },
};

type P = { id: number; name: string; username: string; role: string; twin_id: number | null; active: boolean; avatar: string | null; pay_type: string; hourly_rate: number; per_can_rate: number; royalty_monthly: number; knock_first: number | null; payout_method: string | null; payout_handle: string | null; zones: string | null; turfs: string | null; signed_active: number; signups_month: number; cans_month: number };

/** Everyone in one place: knockers, crew and owners. */
export default async function People({ searchParams }: { searchParams: Promise<{ role?: string; show?: string }> }) {
  await requireOwner();
  const { role = "", show } = await searchParams;
  const sql = await db();
  const month = startOfMonth(todayISO());
  const people = await sql<P[]>`
    select u.id, u.name, u.username, u.role, u.twin_id, u.active, u.avatar, u.pay_type, u.hourly_rate, u.per_can_rate, u.royalty_monthly, u.knock_first, u.payout_method, u.payout_handle,
      (select string_agg(z.name, ', ' order by z.name) from employee_zones ez join zones z on z.id = ez.zone_id where ez.user_id = u.id) as zones,
      (select string_agg(t.name, ', ' order by t.name) from knocker_turfs kt join turfs t on t.id = kt.turf_id where kt.user_id = u.id) as turfs,
      (select count(*)::int from clients c where c.signed_by = u.id and c.status = 'active') as signed_active,
      (select count(*)::int from clients c where c.signed_by = u.id and coalesce(c.start_date, c.created_at::date) >= ${month}) as signups_month,
      (select coalesce(sum(s.cans),0)::int from services s where s.user_id = u.id and s.status = 'done' and s.service_date >= ${month}) as cans_month
    from users u
    where (${role} = '' or u.role = ${role}) and (u.active or ${show === "all"})
    order by u.role = 'owner' desc, u.active desc, u.name`;
  const [{ inactive }] = await sql<{ inactive: number }[]>`select count(*)::int as inactive from users where not active`;
  const invites = await sql<{ id: number; token: string; role: string; name: string | null; created_at: string; state: string }[]>`
    select id, token, role, name, created_at::text,
      case when used_at is not null then 'used' when revoked_at is not null then 'revoked' when expires_at < now() then 'expired' else 'pending' end as state
    from invites where created_at > now() - interval '30 days' order by used_at is not null, created_at desc limit 20`;
  const q = (r: string) => `?${new URLSearchParams({ ...(r ? { role: r } : {}), ...(show ? { show } : {}) })}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="h1">Employees</h1><p className="muted">Can crew and door knockers. Tap someone for everything they&apos;ve done and all their info.</p></div>
        <Link href="/owner/people/invite" className="btn-primary py-2"><Icon name="plus" size={16} />New employee</Link>
      </div>
      {invites.length > 0 && (
        <section className="card space-y-2">
          <h2 className="h2">Sign-up links</h2>
          <ul className="divide-y divide-[var(--border)]">{invites.map((i) => <InviteRow key={i.id} invite={i} />)}</ul>
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {TABS.map(([v, l]) => (
          <Link key={v} href={q(v)} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold border transition-colors ${role === v ? "bg-[var(--accent)] text-white border-transparent" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>{l}</Link>
        ))}
        {inactive > 0 && <Link href={`?${new URLSearchParams({ ...(role ? { role } : {}), ...(show === "all" ? {} : { show: "all" }) })}`} className="ml-auto text-sm text-[var(--muted)] hover:text-[var(--text)]">{show === "all" ? "Hide" : "Show"} {inactive} deactivated</Link>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {people.map((p) => {
          const r = ROLE[p.role] || ROLE.knocker;
          const pay = p.role === "employee"
            ? `${PAY_TYPE_LABEL[p.pay_type] || "No pay"}${p.pay_type === "hourly" ? ` · ${money(p.hourly_rate)}/hr` : p.pay_type === "per_can" ? ` · ${money(p.per_can_rate)}/house` : ""}`
            : p.role === "owner" ? "Owner" : knockPlan(p).label;
          return (
            <Link key={p.id} href={`/owner/people/${p.id}`} className={`card block hover:border-[var(--border-strong)] transition-colors ${p.active ? "" : "opacity-55"}`}>
              <div className="flex items-center gap-3">
                <Avatar name={p.name} src={p.avatar} className="h-11 w-11 bg-[var(--accent-soft)] text-[var(--accent-text)] text-sm font-semibold" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{p.name}</div>
                  <div className="text-xs text-[var(--muted)] truncate">@{p.username}{!p.active ? " · deactivated" : ""}{p.twin_id ? ` · also ${p.role === "employee" ? "a door knocker" : "can crew"}` : ""}</div>
                </div>
                <span className={`pill text-[11px] ${r.look}`}>{r.label}</span>
              </div>
              <div className="mt-3 text-sm text-[var(--text-2)]">{pay}</div>
              {p.role !== "owner" && <div className={`text-xs ${p.payout_method ? "text-[var(--muted)]" : "text-amber-600"}`}>{p.payout_method ? `${p.payout_method}${p.payout_handle ? ` · ${p.payout_handle}` : ""}` : "No payment method yet"}</div>}
              <div className="mt-2 grid grid-cols-2 gap-2">
                {p.role === "employee" ? (
                  <>
                    <Mini n={p.cans_month} l="cans this month" />
                    <Mini n={p.zones || "No zone"} l="zones" small />
                  </>
                ) : (
                  <>
                    <Mini n={p.signed_active} l="active customers" />
                    <Mini n={p.signups_month} l="signed this month" />
                  </>
                )}
              </div>
              {p.role === "knocker" && <div className="mt-2 text-xs text-[var(--muted)] truncate">Turf: {p.turfs || "none"}</div>}
            </Link>
          );
        })}
      </div>
      {people.length === 0 && <p className="card muted text-center">Nobody here yet.</p>}
    </div>
  );
}

function Mini({ n, l, small }: { n: number | string; l: string; small?: boolean }) {
  return <div className="stat-tile px-3 py-2"><div className={`${small ? "text-sm truncate" : "text-lg"} font-bold num`}>{n}</div><div className="text-[0.7rem] text-[var(--muted)]">{l}</div></div>;
}
