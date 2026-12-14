import Link from "next/link";
import { ownerSettings } from "@/lib/owner";
import { requireKnocking } from "@/lib/auth";
import { db } from "@/lib/db";
import { money, prettyDate, todayISO } from "@/lib/util";
import NewCustomerPanel from "@/components/NewCustomerPanel";
import LiveSearch from "@/components/LiveSearch";
import Toast from "@/components/Toast";
import Icon from "@/components/Icon";

type Row = { id: number; name: string; address: string; phone: string | null; email: string | null; status: string; monthly_price: number; start_date: string | null; signed: string | null; paid_to: string | null };

export const metadata = { title: "Customers" };

export default async function Customers({ searchParams }: { searchParams: Promise<{ q?: string; added?: string }> }) {
  const me = await requireKnocking();
  const owner = me.role === "owner";
  const { q: term, added } = await searchParams;
  const sql = await db();
  const q = term?.trim() ? `%${term.trim()}%` : null;
  // Knockers see every customer they have signed, all time; owners see everyone's.
  const rows = await sql<Row[]>`
    select c.id, c.name, c.address, c.phone, c.email, c.status, c.monthly_price, c.start_date::text, u.name as signed,
      (select (max(p.paid_on) + interval '1 month')::date::text from payments p where p.client_id = c.id) as paid_to
    from clients c left join users u on u.id = c.signed_by
    where (${owner} or c.signed_by = ${me.id}) and c.deleted_at is null
      and (${q}::text is null or c.name ilike ${q} or c.address ilike ${q} or c.phone ilike ${q} or c.email ilike ${q} or c.notes ilike ${q} or c.access_notes ilike ${q})
    order by c.created_at desc, c.id desc`;
  const p = { price: (await ownerSettings()).monthly_price };
  const today = todayISO();
  const pill: Record<string, string> = { active: "bg-green-100 text-green-800", paused: "bg-amber-100 text-amber-800", cancelled: "bg-gray-100 text-gray-600" };

  return (
    <div className="space-y-4">
      <header>
        <h1 className="h1">Customers</h1>
        <p className="muted mt-1">{owner ? "Everyone signed up, newest first." : "Everyone you've signed, newest first."}</p>
      </header>
      {added && <Toast message="Customer added" />}
      <NewCustomerPanel today={todayISO()} defaultPrice={p?.price ?? undefined} />
      <LiveSearch placeholder="Search name, address, phone, email, notes…" />
      <p className="muted num">{rows.length} {rows.length === 1 ? "customer" : "customers"}{term ? ` matching “${term}”` : ""}</p>
      <div className="card p-0">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center text-center gap-2 px-6 py-12">
            <span className="grid place-items-center h-11 w-11 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--muted)]"><Icon name={term ? "search" : "customers"} size={20} /></span>
            <div className="font-medium">{term ? "No matches" : "No customers yet"}</div>
            <p className="muted max-w-xs">{term ? "Try a name, street or phone number." : "Tap New customer, or sign someone up from the map."}</p>
          </div>
        ) : (
          <ul className="divide-y">
            {rows.map((c) => (
              <li key={c.id}>
                <Link href={`/clients/${c.id}`} className="group flex items-center gap-3 px-4 py-3.5">
                  <span className="grid place-items-center h-9 w-9 shrink-0 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[0.72rem] font-semibold text-[var(--text-2)]">
                    {c.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium truncate">{c.name}</span>
                      <span className={`pill shrink-0 capitalize ${pill[c.status] || pill.cancelled}`}>{c.status}</span>
                      {c.status === "active" && <span className={`pill shrink-0 ${c.paid_to && c.paid_to >= today ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{!c.paid_to ? "No card yet" : c.paid_to >= today ? "Paid up" : "Payment late"}</span>}
                    </div>
                    <div className="muted truncate">{c.address}</div>
                    <div className="mt-0.5 text-[0.78rem] text-[var(--muted)] truncate num">
                      Signed {prettyDate(c.start_date)} · {money(c.monthly_price)}/mo{owner && c.signed ? ` · ${c.signed}` : ""}{c.phone ? ` · ${c.phone}` : ""}
                    </div>
                  </div>
                  <Icon name="chevronRight" size={16} className="shrink-0 text-[var(--muted)] opacity-0 -translate-x-1 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
