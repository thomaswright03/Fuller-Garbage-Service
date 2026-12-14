import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { PAY_TYPE_LABEL, knockPlan } from "@/lib/pay";
import InviteRow from "@/components/InviteRow";
import { TZ, money, startOfMonth, todayISO } from "@/lib/util";
import Avatar from "@/components/Avatar";
import Icon from "@/components/Icon";

export const metadata = { title: "Employees" };
export const dynamic = "force-dynamic";

const TABS = [["", "Everyone"], ["employee", "Can crew"], ["knocker", "Door knockers"], ["owner", "Owners"]] as const;
const ROLE: Record<string, { label: string; look: string }> = {
  owner: { label: "Owner", look: "bg-[var(--text)] text-[var(--surface)]" },
  knocker: { label: "Door knocker", look: "bg-amber-100 text-amber-800" },
  employee: { label: "Can crew", look: "bg-[var(--accent-soft)] text-[var(--accent-text)]" },
};

type P = { id: number; name: string; username: string; role: string; twin_id: number | null; active: boolean; avatar: string | null; pay_type: string; hourly_rate: number; per_can_rate: number; royalty_monthly: number; knock_first: number | null; payout_method: string | null; payout_handle: string | null; zones: string | null; turfs: string | null; signed_active: number; signed_all: number; signups_month: number; cans_month: number; done30: number; skip30: number; last_at: string | null; idle_days: number | null };

/** Everyone in one place: knockers, crew and owners. */
export default async function People({ searchParams }: { searchParams: Promise<{ role?: string; show?: string; warn?: string }> }) {
  await requireOwner();
  const { role = "", show, warn } = await searchParams;
  const sql = await db();
  const month = startOfMonth(todayISO());
  const people = await sql<P[]>`
    select u.id, u.name, u.username, u.role, u.twin_id, u.active, u.avatar, u.pay_type, u.hourly_rate, u.per_can_rate, u.royalty_monthly, u.knock_first, u.payout_method, u.payout_handle,
      (select string_agg(z.name, ', ' order by z.name) from employee_zones ez join zones z on z.id = ez.zone_id where ez.user_id = u.id) as zones,
      (select string_agg(t.name, ', ' order by t.name) from knocker_turfs kt join turfs t on t.id = kt.turf_id where kt.user_id = u.id) as turfs,
      (select count(*)::int from clients c where c.signed_by = u.id and c.status = 'active') as signed_active,
      (select count(*)::int from clients c where c.signed_by = u.id and coalesce(c.start_date, c.created_at::date) >= ${month}) as signups_month,
      (select coalesce(sum(s.cans),0)::int from services s where s.user_id = u.id and s.status = 'done' and s.service_date >= ${month}) as cans_month,
      (select count(*)::int from clients c where c.signed_by = u.id) as signed_all,
      (select count(*)::int from services s where s.user_id = u.id and s.status = 'done' and s.service_date >= current_date - 30) as done30,
      (select count(*)::int from services s where s.user_id = u.id and s.status = 'skipped' and s.service_date >= current_date - 30) as skip30,
      to_char(la.at at time zone ${TZ}, 'Mon FMDD') as last_at,
      (extract(epoch from now() - la.at) / 86400)::int as idle_days
    from users u
    cross join lateral (select greatest(
      (select max(s.created_at) from services s where s.user_id = u.id),
      (select max(l.created_at) from leads l where l.knocked_by = u.id),
      (select max(t.start_at) from time_entries t where t.user_id = u.id)) as at) la
    where (${role} = '' or u.role = ${role}) and (u.active or ${show === "all"})
    order by u.role = 'owner' desc, u.active desc, u.name`;
  const [{ inactive }] = await sql<{ inactive: number }[]>`select count(*)::int as inactive from users where not active`;
  const invites = await sql<{ id: number; token: string; role: string; name: string | null; created_at: string; state: string }[]>`
    select id, token, role, name, created_at::text,
      'pending' as state
    from invites where used_at is null and revoked_at is null and expires_at >= now() order by created_at desc limit 20`;
  const q = (r: string) => `?${new URLSearchParams({ ...(r ? { role: r } : {}), ...(show ? { show } : {}) })}`;
  const flagged = people.map((p) => ({ p, warns: warnings(p) }));
  const needing = flagged.filter((x) => x.warns.length > 0).length;
  const shown = warn ? flagged.filter((x) => x.warns.length > 0) : flagged;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="h1">Employees</h1><p className="muted">Can crew and door knockers. Tap someone for everything they&apos;ve done and all their info.</p></div>
        <Link href="/owner/people/invite" className="btn-primary py-2"><Icon name="plus" size={16} />New employee</Link>
      </div>
      {invites.length > 0 && (
        <section className="card space-y-2">
          <h2 className="h2">Sign-up links waiting to be used</h2>
          <ul className="divide-y divide-[var(--border)]">{invites.map((i) => <InviteRow key={i.id} invite={i} />)}</ul>
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {TABS.map(([v, l]) => (
          <Link key={v} href={q(v)} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold border transition-colors ${role === v ? "bg-[var(--accent)] text-white border-transparent" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>{l}</Link>
        ))}
        {needing > 0 && <Link href={warn ? q(role) : `${q(role)}${q(role).length > 1 ? "&" : ""}warn=1`} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold border transition-colors ${warn ? "bg-amber-500 text-white border-transparent" : "border-amber-400/60 text-amber-700 hover:bg-amber-400/10"}`}>Needs attention · {needing}</Link>}
        {inactive > 0 && <Link href={`?${new URLSearchParams({ ...(role ? { role } : {}), ...(show === "all" ? {} : { show: "all" }) })}`} className="ml-auto text-sm text-[var(--muted)] hover:text-[var(--text)]">{show === "all" ? "Hide" : "Show"} {inactive} deactivated</Link>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map(({ p, warns }) => {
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
                  <div className="text-xs text-[var(--muted)] truncate">@{p.username}{!p.active ? " · deactivated" : ""}{p.twin_id ? ` · also ${p.role === "employee" ? "knocks" : "crew"}` : ""}</div>
                </div>
                <span className={`pill text-xs ${r.look}`}>{r.label}</span>
              </div>
              <div className="mt-3 text-sm text-[var(--text-2)]">{pay}</div>
              {p.role !== "owner" && p.payout_method && <div className="text-xs text-[var(--muted)]">{p.payout_method}{p.payout_handle ? ` · ${p.payout_handle}` : ""}</div>}
              <div className="mt-2 grid grid-cols-2 gap-2">
                {p.role === "employee" ? (
                  <>
                    <Mini n={p.cans_month} l="cans this month" />
                    <Mini n={p.done30 + p.skip30 > 0 ? `${Math.round((p.done30 / (p.done30 + p.skip30)) * 100)}%` : "—"} l="stops done, not skipped (30 days)" warn={p.done30 + p.skip30 >= 10 && p.skip30 / (p.done30 + p.skip30) > 0.1} />
                  </>
                ) : (
                  <>
                    <Mini n={p.signups_month} l="signed this month" />
                    <Mini n={p.signed_all > 0 ? `${Math.round((p.signed_active / p.signed_all) * 100)}%` : "—"} l={`of their ${p.signed_all} sign-ups still active`} warn={p.signed_all >= 5 && p.signed_active / p.signed_all < 0.7} />
                  </>
                )}
              </div>
              {p.role !== "owner" && <div className="mt-2 text-xs text-[var(--muted)] truncate">{p.role === "employee" ? `Zones: ${p.zones || "none"}` : `Knocking areas: ${p.turfs || "none"}`}</div>}
              <div className="text-xs text-[var(--muted)]">{p.last_at ? `Last worked ${p.idle_days === 0 ? "today" : p.idle_days === 1 ? "yesterday" : p.last_at}` : "No work logged yet"}</div>
              {warns.length > 0 && (
                <ul className="mt-2 space-y-1 border-t border-[var(--border)] pt-2">
                  {warns.map((w) => <li key={w} className="flex items-start gap-1.5 text-xs font-medium text-amber-700"><span className="mt-px grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full bg-amber-400 text-xs font-bold text-white">!</span>{w}</li>)}
                </ul>
              )}
            </Link>
          );
        })}
      </div>
      {shown.length === 0 && <p className="card muted text-center">{warn ? "Nobody needs attention." : "Nobody here yet."}</p>}
    </div>
  );
}

/** What an owner should fix or look at for this person. Deactivated people and owners get none. */
function warnings(p: P): string[] {
  if (!p.active || p.role === "owner") return [];
  const w: string[] = [];
  const crew = p.role === "employee";
  if (!p.payout_method) w.push("No way to pay them yet");
  else if (!p.payout_handle && !["Cash", "Check"].includes(p.payout_method)) w.push(`No ${p.payout_method} handle to pay them at`);
  if (crew && !p.zones) w.push("Not on any zone");
  if (!crew && !p.turfs) w.push("No knocking area assigned");
  if (crew && p.pay_type === "none") w.push("No pay set");
  if (!crew && !(Number(p.knock_first) > 0) && !(Number(p.royalty_monthly) > 0)) w.push("No pay set");
  if (p.last_at == null) w.push("Hasn't logged any work yet");
  else if ((p.idle_days ?? 0) >= 14) w.push(`No work logged in ${p.idle_days} days`);
  if (crew && p.done30 + p.skip30 >= 10 && p.skip30 / (p.done30 + p.skip30) > 0.1) w.push(`Skipped ${p.skip30} of ${p.done30 + p.skip30} stops in the last 30 days`);
  if (!crew && p.signed_all >= 5 && p.signed_active / p.signed_all < 0.7) w.push(`${p.signed_all - p.signed_active} of their ${p.signed_all} sign-ups cancelled`);
  return w;
}

function Mini({ n, l, small, warn }: { n: number | string; l: string; small?: boolean; warn?: boolean }) {
  return <div className="stat-tile px-3 py-2"><div className={`${small ? "text-sm truncate" : "text-lg"} font-bold num ${warn ? "text-amber-600" : ""}`}>{n}</div><div className="text-[0.7rem] text-[var(--muted)]">{l}</div></div>;
}
