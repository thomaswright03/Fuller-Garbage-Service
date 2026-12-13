import Link from "next/link";
import { requireKnocking } from "@/lib/auth";
import { db } from "@/lib/db";
import { money, prettyDate, todayISO } from "@/lib/util";
import NewCustomerPanel from "@/components/NewCustomerPanel";

type Row = { id: number; name: string; address: string; phone: string | null; email: string | null; status: string; weekly_price: number; start_date: string | null; signed: string | null };

export default async function Customers({ searchParams }: { searchParams: Promise<{ q?: string; added?: string }> }) {
  const me = await requireKnocking();
  const owner = me.role === "owner";
  const { q: term, added } = await searchParams;
  const sql = await db();
  const q = term?.trim() ? `%${term.trim()}%` : null;
  // Knockers see every customer they have signed, all time; owners see everyone's.
  const rows = await sql<Row[]>`
    select c.id, c.name, c.address, c.phone, c.email, c.status, c.weekly_price, c.start_date::text, u.name as signed
    from clients c left join users u on u.id = c.signed_by
    where (${owner} or c.signed_by = ${me.id})
      and (${q}::text is null or c.name ilike ${q} or c.address ilike ${q} or c.phone ilike ${q} or c.email ilike ${q} or c.notes ilike ${q} or c.access_notes ilike ${q})
    order by c.created_at desc, c.id desc`;
  const [p] = await sql<{ price: number | null }[]>`select (select weekly_price from clients order by id desc limit 1) as price`;
  const pill: Record<string, string> = { active: "bg-green-100 text-green-800", paused: "bg-amber-100 text-amber-800", cancelled: "bg-gray-100 text-gray-600" };

  return (
    <div className="space-y-4">
      <h1 className="h1">Customers</h1>
      {added && <div className="rounded-xl bg-green-100 text-green-900 p-3 font-medium">🎉 Customer added.</div>}
      <NewCustomerPanel today={todayISO()} defaultPrice={p?.price ?? undefined} />
      <form className="flex gap-2">
        <input name="q" defaultValue={term} placeholder="Search name, address, phone, email, notes…" className="input" autoComplete="off" />
        <button className="btn-secondary shrink-0">Search</button>
        {term && <Link href="/customers" className="btn-secondary shrink-0">Clear</Link>}
      </form>
      <p className="muted">{rows.length} {owner ? "customers" : "customers you've signed"}{term ? ` matching “${term}”` : ""} • newest first</p>
      <div className="card p-0">
        {rows.length === 0 ? (
          <p className="muted p-4">{term ? "No customers match that search." : "No customers yet. Tap New customer, or sign someone up from the Knock screen."}</p>
        ) : (
          <ul className="divide-y">
            {rows.map((c) => (
              <li key={c.id}>
                <Link href={`/clients/${c.id}`} className="flex justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{c.name}</div>
                    <div className="muted truncate">{c.address}</div>
                    <div className="muted truncate">{[c.phone, c.email].filter(Boolean).join(" • ") || "No contact info"}</div>
                    <div className="muted">Signed {prettyDate(c.start_date)} • {money(c.weekly_price)}/wk{owner && c.signed ? ` • by ${c.signed}` : ""}</div>
                  </div>
                  <span className={`pill h-fit shrink-0 ${pill[c.status] || pill.cancelled}`}>{c.status}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
