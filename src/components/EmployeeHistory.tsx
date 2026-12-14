import { db } from "@/lib/db";
import { PAY_TYPE_LABEL, knockPlan, payroll } from "@/lib/pay";
import { LEAD_STATUS, TZ, colorName, money, prettyDate, todayISO } from "@/lib/util";
import Avatar from "./Avatar";

type U = { id: number; name: string; username: string; phone: string | null; email: string | null; role: string; pay_type: string; hourly_rate: number; per_can_rate: number; royalty_monthly: number; knock_first: number | null; payout_method: string | null; payout_handle: string | null; avatar: string | null; hired_on: string | null; since: string; active: boolean };

/** Pay periods (10th to 9th), newest first. */
function periods(n: number, day = 10) {
  const t = todayISO();
  const [y, m, d] = t.split("-").map(Number);
  const iso = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10);
  const startM = d >= day ? m : m - 1;
  return Array.from({ length: n }, (_, i) => ({ from: iso(y, startM - i, day), to: iso(y, startM - i + 1, day - 1) }));
}
const short = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Owner's view of one employee: everything we know about them and everything they've done. */
export default async function EmployeeHistory({ userId }: { userId: number }) {
  const sql = await db();
  const [u] = await sql<U[]>`select id, name, username, phone, email, role, pay_type, hourly_rate, per_can_rate, royalty_monthly, knock_first, payout_method, payout_handle, avatar,
    hired_on::text, (created_at at time zone ${TZ})::date::text as since, active from users where id = ${userId}`;
  if (!u) return null;
  // Owners can do both jobs ("Work as me"): show each history they have.
  const [did] = await sql<{ stops: number; doors: number }[]>`select (select count(*)::int from services where user_id = ${userId}) as stops, (select count(*)::int from leads where knocked_by = ${userId}) as doors`;
  const isOwner = u.role === "owner";
  const crew = u.role === "employee" || (isOwner && did.stops > 0);
  const knocks = u.role === "knocker" || (isOwner && did.doors > 0);
  const [rp] = await sql<{ value: string }[]>`select value from settings where key = 'zone_run_pay'`;
  const runPay = rp && rp.value !== "" ? Number(rp.value) : 20;
  const crewRate = u.pay_type === "per_zone" ? `${money(runPay)} per zone run` : u.pay_type === "per_can" ? `${money(u.per_can_rate)} per house` : u.pay_type === "hourly" ? `${money(u.hourly_rate)} per hour` : PAY_TYPE_LABEL[u.pay_type] || "No pay set";
  const rate = isOwner ? `Can crew: ${u.pay_type === "none" ? "not paid" : crewRate} · Knocking: ${knockPlan(u).label}` : crew ? crewRate : knockPlan(u).label;
  const zones = await sql<{ name: string; color: string }[]>`select z.name, z.color from employee_zones ez join zones z on z.id = ez.zone_id where ez.user_id = ${u.id} order by z.name`;
  const turfs = await sql<{ name: string; color: string }[]>`select t.name, t.color from knocker_turfs kt join turfs t on t.id = kt.turf_id where kt.user_id = ${u.id} order by t.name`;
  const payouts = await sql<{ id: number; amount: number; paid_on: string; note: string | null }[]>`select id, amount::float, paid_on::text, note from payouts where user_id = ${u.id} order by paid_on desc, id desc`;
  const paidTotal = payouts.reduce((a, p) => a + p.amount, 0);

  const ps = periods(6);
  const crewRows = crew ? await Promise.all(ps.map(async (p) => {
    const [l] = await payroll(p.from, p.to < todayISO() ? p.to : todayISO(), u.id);
    const [s] = await sql<{ done: number; skipped: number }[]>`select count(*) filter (where status = 'done')::int as done, count(*) filter (where status = 'skipped')::int as skipped
      from services where user_id = ${u.id} and service_date between ${p.from} and ${p.to}`;
    return { ...p, runs: l?.runs || 0, cans: l?.houses || 0, hours: l?.hours || 0, done: s.done, skipped: s.skipped, earned: l?.earned || 0 };
  })) : [];
  const stops = crew ? await sql<{ id: number; date: string; kind: string; status: string; skip_reason: string | null; address: string }[]>`
    select s.id, s.service_date::text as date, s.kind, s.status, s.skip_reason, c.address from services s join clients c on c.id = s.client_id
    where s.user_id = ${u.id} order by s.service_date desc, s.id desc limit 40` : [];
  const [life] = crew ? await sql<{ done: number; skipped: number; days: number; first: string | null }[]>`
    select count(*) filter (where status = 'done')::int as done, count(*) filter (where status = 'skipped')::int as skipped, count(distinct service_date)::int as days, min(service_date)::text as first
    from services where user_id = ${u.id}` : [null];

  const knock = knocks ? await sql<{ month: string; doors: number; signed: number }[]>`
    select to_char(created_at at time zone ${TZ}, 'YYYY-MM') as month, count(*)::int as doors, count(*) filter (where status = 'client')::int as signed
    from leads where knocked_by = ${u.id} group by 1 order by 1 desc limit 6` : [];
  const signed = knocks ? await sql<{ id: number; address: string; status: string; start: string }[]>`
    select c.id, c.address, c.status, coalesce(c.start_date, c.created_at::date)::text as start from clients c
    where c.signed_by = ${u.id} or c.id in (select client_id from leads where knocked_by = ${u.id} and client_id is not null)
    union all select -l.id, l.address, 'active', (l.created_at at time zone ${TZ})::date::text from leads l where l.knocked_by = ${u.id} and l.status = 'client' and l.client_id is null
    order by start desc` : [];
  const pins = knocks ? await sql<{ id: number; address: string; status: string; at: string }[]>`
    select id, address, status, (created_at at time zone ${TZ})::date::text as at from leads where knocked_by = ${u.id} order by created_at desc limit 30` : [];

  const info: [string, React.ReactNode][] = [
    ["Job", isOwner ? "Owner" : crew ? "Can crew" : "Door knocker"],
    ["Pay", rate],
    ["Paid by", u.payout_method ? `${u.payout_method}${u.payout_handle ? ` · ${u.payout_handle}` : ""}` : <span key="m" className="text-amber-600">Not set</span>],
    ["Phone", u.phone ? <a key="p" href={`tel:${u.phone}`} className="underline underline-offset-2">{u.phone}</a> : "—"],
    ["Email", u.email || "—"],
    ["Username", `@${u.username}`],
    ["Started", prettyDate(u.hired_on || u.since)],
    [crew ? "Zones" : "Knocking areas", (crew ? zones : turfs).length ? (crew ? zones : turfs).map((z) => (
      <span key={z.name} className="mr-2 inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: z.color }} />{crew ? `(${colorName(z.color)}) ` : ""}{z.name}</span>)) : "None"],
  ];

  return (
    <div className="space-y-4">
      <section className="card overflow-hidden p-0">
        <div className="flex items-center gap-4 bg-[linear-gradient(135deg,color-mix(in_srgb,var(--accent)_20%,var(--surface)),var(--surface))] p-4">
          <Avatar name={u.name} src={u.avatar} className="h-16 w-16 bg-[var(--accent-soft)] text-xl font-bold text-[var(--accent-text)]" />
          <div className="min-w-0 flex-1">
            <div className="text-xl font-bold">{u.name}</div>
            <div className="text-sm text-[var(--muted)]">{info[0][1]} · {rate}{u.active ? "" : " · deactivated"}</div>
          </div>
          <div className="text-right"><div className="text-2xl font-bold num">{money(paidTotal)}</div><div className="text-xs text-[var(--muted)]">paid all time</div></div>
        </div>
        <dl className="grid gap-x-6 gap-y-2 p-4 text-sm sm:grid-cols-2">
          {info.map(([k, v]) => <div key={k} className="flex gap-3"><dt className="w-28 shrink-0 text-[var(--muted)]">{k}</dt><dd className="min-w-0 font-medium">{v}</dd></div>)}
        </dl>
      </section>

      {crew && (
        <section className="card space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="h2">Work by pay period</h2><span className="text-xs text-[var(--muted)]">All time: {life?.done || 0} stops done · {life?.skipped || 0} skipped · {life?.days || 0} days{life?.first ? ` since ${prettyDate(life.first)}` : ""}</span></div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-[var(--muted)]"><th className="py-1 pr-3 font-medium">Period</th><th className="pr-3 font-medium">Runs</th><th className="pr-3 font-medium">Houses</th>{u.pay_type === "hourly" && <th className="pr-3 font-medium">Hours</th>}<th className="pr-3 font-medium">Stops</th><th className="pr-3 font-medium">Skipped</th><th className="text-right font-medium">Earned</th></tr></thead>
              <tbody className="divide-y divide-[var(--border)]">
                {crewRows.map((r) => <tr key={r.from} className="num"><td className="py-1.5 pr-3 font-medium">{short(r.from)} – {short(r.to)}</td><td className="pr-3">{r.runs}</td><td className="pr-3">{r.cans}</td>{u.pay_type === "hourly" && <td className="pr-3">{r.hours}</td>}<td className="pr-3">{r.done}</td><td className={`pr-3 ${r.skipped ? "text-amber-600" : ""}`}>{r.skipped}</td><td className="text-right font-semibold">{money(r.earned)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {crew && (
        <section className="card space-y-2">
          <h2 className="h2">Recent stops</h2>
          {stops.length === 0 ? <p className="muted">No stops yet.</p> : (
            <ul className="max-h-80 divide-y divide-[var(--border)] overflow-y-auto text-sm">
              {stops.map((s) => <li key={s.id} className="flex items-center gap-2 py-1.5"><span className="w-14 shrink-0 text-xs text-[var(--muted)]">{short(s.date)}</span><span className="min-w-0 flex-1 truncate">{s.address.split(",")[0]}</span><span className="text-xs text-[var(--muted)]">{s.kind === "in" ? "back-up" : "curb"}</span><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.status === "done" ? "bg-emerald-500/15 text-emerald-700" : "bg-amber-400/25 text-amber-800"}`}>{s.status === "done" ? "Done" : `Skipped${s.skip_reason ? `: ${s.skip_reason}` : ""}`}</span></li>)}
            </ul>
          )}
        </section>
      )}

      {knocks && (
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="card space-y-2">
            <h2 className="h2">Door knocking by month</h2>
            {knock.length === 0 ? <p className="muted">No doors yet.</p> : (
              <ul className="space-y-1.5 text-sm">
                {knock.map((k) => <li key={k.month} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2"><span className="font-medium">{new Date(k.month + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })}</span><span className="h-2.5 overflow-hidden rounded-full bg-[var(--border)]"><span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.min(100, (k.doors / Math.max(...knock.map((x) => x.doors))) * 100)}%` }} /></span><span className="num text-xs"><b>{k.signed}</b> signed · {k.doors} doors</span></li>)}
              </ul>
            )}
          </div>
          <div className="card space-y-2">
            <h2 className="h2">Customers signed · {signed.length}</h2>
            <ul className="max-h-64 divide-y divide-[var(--border)] overflow-y-auto text-sm">
              {signed.map((c) => <li key={c.id} className={`flex justify-between gap-2 py-1.5 ${c.status === "cancelled" ? "line-through opacity-60" : ""}`}><span className="truncate">{c.address.split(",")[0]}</span><span className="shrink-0 text-xs text-[var(--muted)]">{short(c.start)}</span></li>)}
              {signed.length === 0 && <li className="muted py-2">None yet.</li>}
            </ul>
          </div>
          <div className="card space-y-2 lg:col-span-2">
            <h2 className="h2">Recent doors</h2>
            <ul className="max-h-64 divide-y divide-[var(--border)] overflow-y-auto text-sm">
              {pins.map((p) => <li key={p.id} className="flex items-center gap-2 py-1.5"><span className="w-14 shrink-0 text-xs text-[var(--muted)]">{short(p.at)}</span><span className="min-w-0 flex-1 truncate">{p.address.split(",")[0]}</span><span className="flex items-center gap-1 text-xs"><span className="h-2 w-2 rounded-full" style={{ background: LEAD_STATUS[p.status]?.color || "#999" }} />{LEAD_STATUS[p.status]?.label || p.status}</span></li>)}
            </ul>
          </div>
        </section>
      )}

      <section className="card space-y-2">
        <h2 className="h2">Payments to them · {payouts.length}</h2>
        {payouts.length === 0 ? <p className="muted">Nothing paid yet.</p> : (
          <ul className="max-h-64 divide-y divide-[var(--border)] overflow-y-auto text-sm">
            {payouts.map((p) => <li key={p.id} className="flex justify-between gap-2 py-1.5"><span>{prettyDate(p.paid_on)}{p.note ? <span className="text-[var(--muted)]"> · {p.note.replace(/\s*\(period:[^)]*\)/, "")}</span> : null}</span><span className="font-semibold num">{money(p.amount)}</span></li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
