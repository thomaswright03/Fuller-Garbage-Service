import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { DAYS, money, prettyDate, todayISO } from "@/lib/util";
import Icon from "@/components/Icon";

export const metadata = { title: "Customers" };
export const dynamic = "force-dynamic";

type Row = { id: number; name: string; address: string; status: string; garbage_day: string | null; zone_name: string | null; zone_color: string | null; zone_day: string | null; signer: string | null; start_date: string | null; monthly_price: number; has_photo: boolean; hold_until: string | null };
type SP = { q?: string; zone?: string; day?: string; status?: string; by?: string };

/** Every customer, with search and filters. */
export default async function OwnerCustomers({ searchParams }: { searchParams: Promise<SP> }) {
  await requireOwner();
  const sp = await searchParams;
  const sql = await db();
  const today = todayISO();
  const q = (sp.q || "").trim();
  const like = `%${q}%`;
  const zones = await sql<{ id: number; name: string }[]>`select id, name from zones order by name`;
  const signers = await sql<{ id: number; name: string }[]>`select distinct u.id, u.name from users u join clients c on c.signed_by = u.id order by u.name`;
  const rows = await sql<Row[]>`
    select c.id, c.name, c.address, c.status, c.garbage_day, z.name as zone_name, z.color as zone_color, z.pickup_day as zone_day, su.name as signer,
      c.start_date, c.monthly_price, c.cans_photo is not null as has_photo,
      (select max(h.end_date) from customer_holds h where h.client_id = c.id and ${today}::date between h.start_date and h.end_date) as hold_until
    from clients c left join zones z on z.id = c.zone_id left join users su on su.id = c.signed_by
    where (${q} = '' or c.name ilike ${like} or c.address ilike ${like} or coalesce(c.phone,'') ilike ${like} or coalesce(c.email,'') ilike ${like})
      and (${sp.zone || ""} = '' or (${sp.zone || ""} = 'none' and c.zone_id is null) or c.zone_id::text = ${sp.zone || ""})
      and (${sp.day || ""} = '' or c.garbage_day = ${sp.day || ""})
      and (${sp.status || ""} in ('', 'deleted') or c.status = ${sp.status || ""})
      and (c.deleted_at is not null) = (${sp.status || ""} = 'deleted')
      and (${sp.by || ""} = '' or c.signed_by::text = ${sp.by || ""})
    order by c.status = 'active' desc, coalesce(c.start_date, c.created_at::date) desc, c.id desc`;
  const active = rows.filter((r) => r.status === "active");
  const filtered = !!(q || sp.zone || sp.day || sp.status || sp.by);
  const sel = "input py-2 text-sm w-auto";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="h1">Customers</h1>
          <p className="muted">{rows.length} shown · {active.length} active · {money(active.reduce((a, r) => a + Number(r.monthly_price), 0))}/mo</p>
        </div>
        <Link href="/clients/new" className="btn-primary py-2"><Icon name="plus" size={16} />New customer</Link>
      </div>

      <form className="card p-3 flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-48">
          <Icon name="search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
          <input name="q" defaultValue={q} placeholder="Search name, address, phone, email" className="input py-2 pl-9 text-sm" />
        </div>
        <select name="zone" defaultValue={sp.zone || ""} className={sel} aria-label="Zone"><option value="">All zones</option><option value="none">No zone</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select>
        <select name="day" defaultValue={sp.day || ""} className={sel} aria-label="Garbage day"><option value="">Any day</option>{DAYS.map((d) => <option key={d}>{d}</option>)}</select>
        <select name="status" defaultValue={sp.status || ""} className={sel} aria-label="Status"><option value="">Any status</option><option value="active">Active</option><option value="paused">Paused</option><option value="cancelled">Cancelled</option><option value="deleted">Deleted</option></select>
        <select name="by" defaultValue={sp.by || ""} className={sel} aria-label="Signed by"><option value="">Anyone signed</option>{signers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <button className="btn-secondary py-2 text-sm">Filter</button>
        {filtered && <Link href="/owner/customers" className="text-sm text-[var(--muted)] hover:text-[var(--text)] px-1">Clear</Link>}
      </form>

      {/* Laptop: table */}
      <div className="card p-0 overflow-x-auto hidden md:block">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-[var(--muted)] border-b border-[var(--border)]">
            <tr><th className="px-4 py-3 font-semibold">Customer</th><th className="px-3 py-3 font-semibold">Zone</th><th className="px-3 py-3 font-semibold">Pickup</th><th className="px-3 py-3 font-semibold">Signed by</th><th className="px-3 py-3 font-semibold">Started</th><th className="px-3 py-3 font-semibold">Status</th><th className="px-3 py-3 font-semibold text-right">Price</th></tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-[var(--surface-2)]">
                <td className="px-4 py-2.5"><Link href={`/owner/customers/${r.id}`} className="block"><span className="font-semibold">{r.name}</span>{!r.has_photo && <span className="ml-1.5 text-[var(--muted)]" title="No can photo yet"><Icon name="camera" size={12} className="inline" /></span>}<span className="block text-xs text-[var(--muted)] truncate max-w-72">{r.address}</span></Link></td>
                <td className="px-3 py-2.5">{r.zone_name ? <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: r.zone_color || "#999" }} />{r.zone_name}</span> : <span className="text-amber-700">None</span>}</td>
                <td className="px-3 py-2.5">{r.garbage_day || "—"}{r.zone_day && r.garbage_day && r.zone_day !== r.garbage_day && <span className="ml-1.5 pill bg-amber-100 text-amber-800 text-xs">Runs {r.zone_day.slice(0, 3)}, city pickup {r.garbage_day.slice(0, 3)}</span>}</td>
                <td className="px-3 py-2.5">{r.signer || "—"}</td>
                <td className="px-3 py-2.5 whitespace-nowrap">{prettyDate(r.start_date)}</td>
                <td className="px-3 py-2.5"><StatusPill status={sp.status === "deleted" ? "deleted" : r.status} hold={r.hold_until} /></td>
                <td className="px-3 py-2.5 text-right num">{money(r.monthly_price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-6 text-center muted">No customers match.</p>}
      </div>

      {/* Phone: list */}
      <ul className="md:hidden space-y-2">
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={`/owner/customers/${r.id}`} className="card block p-3.5">
              <div className="flex items-start justify-between gap-2"><span className="font-semibold">{r.name}</span><StatusPill status={sp.status === "deleted" ? "deleted" : r.status} hold={r.hold_until} /></div>
              <div className="text-sm text-[var(--muted)] truncate">{r.address}</div>
              <div className="mt-1 text-xs text-[var(--muted)]">{r.garbage_day || "No day"} · {r.zone_name || "No zone"}{r.signer ? ` · by ${r.signer}` : ""}</div>
            </Link>
          </li>
        ))}
        {rows.length === 0 && <p className="p-6 text-center muted">No customers match.</p>}
      </ul>
    </div>
  );
}

function StatusPill({ status, hold }: { status: string; hold: string | null }) {
  if (hold) return <span className="pill bg-sky-500/15 text-sky-700 crew-new-chip whitespace-nowrap">On hold until {prettyDate(hold)}</span>;
  const look = status === "active" ? "bg-[var(--accent-soft)] text-[var(--accent-text)]" : status === "paused" ? "bg-amber-100 text-amber-800" : "bg-[var(--surface-2)] text-[var(--muted)]";
  return <span className={`pill capitalize ${look}`}>{status}</span>;
}
