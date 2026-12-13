import Link from "next/link";
import { requireKnocking } from "@/lib/auth";
import { db } from "@/lib/db";
import { RELEASE_DAYS } from "@/lib/knocking";
import { addDays, prettyDate, todayISO } from "@/lib/util";
import { claimLead, reassignLead } from "../../actions";

type Row = { id: number; address: string; name: string | null; phone: string | null; notes: string | null; follow_up_date: string | null; owner_id: number | null; owner: string | null; knocker: string | null };

export default async function ComeBacks() {
  const me = await requireKnocking();
  const owner = me.role === "owner";
  const sql = await db();
  const today = todayISO();
  const cutoff = addDays(today, -RELEASE_DAYS); // follow-up dates before this are back in the pool
  const rows = await sql<Row[]>`
    select l.id, l.address, l.name, l.phone, l.notes, l.follow_up_date::text, l.owner_id, o.name as owner, k.name as knocker
    from leads l left join users o on o.id = l.owner_id left join users k on k.id = l.knocked_by
    where l.status = 'come_back' order by l.follow_up_date nulls first, l.id`;
  const released = (r: Row) => !r.owner_id || !r.follow_up_date || r.follow_up_date < cutoff;
  const mine = rows.filter((r) => r.owner_id === me.id && !released(r));
  const pool = rows.filter((r) => released(r));
  const others = owner ? rows.filter((r) => r.owner_id !== me.id && !released(r)) : [];
  const people = owner ? await sql<{ id: number; name: string }[]>`select id, name from users where active and role in ('owner', 'knocker') order by name` : [];

  const due = (r: Row) => {
    if (!r.follow_up_date) return { text: "No date", cls: "bg-gray-100 text-gray-700" };
    if (r.follow_up_date === cutoff) return { text: "Last day! Back to pool tomorrow", cls: "bg-red-100 text-red-800" };
    if (r.follow_up_date < today) return { text: `Overdue • ${prettyDate(r.follow_up_date)}`, cls: "bg-red-100 text-red-800" };
    if (r.follow_up_date === today) return { text: "Today", cls: "bg-amber-100 text-amber-800" };
    return { text: prettyDate(r.follow_up_date), cls: "bg-gray-100 text-gray-700" };
  };

  const Item = ({ r, take, assign }: { r: Row; take?: boolean; assign?: boolean }) => (
    <li className="py-3 space-y-2">
      <div className="flex justify-between gap-2">
        <Link href={`/leads/${r.id}`} className="min-w-0">
          <div className="font-medium truncate">{r.address}</div>
          <div className="muted truncate">{r.name || "No name"}{r.notes ? ` • ${r.notes}` : ""}</div>
          {(owner || take) && <div className="muted">Knocked by {r.knocker || "?"}{r.owner && !take ? ` • has it: ${r.owner}` : ""}</div>}
        </Link>
        {!take && <span className={`pill h-fit shrink-0 ${due(r).cls}`}>{due(r).text}</span>}
      </div>
      <div className="flex gap-2">
        {!take && <Link href={`/leads/${r.id}`} className="btn-secondary py-1.5 px-3 text-sm">Log the revisit</Link>}
        {take && (
          <form action={claimLead}><input type="hidden" name="id" value={r.id} /><button className="btn-primary py-1.5 px-3 text-sm">Take it</button></form>
        )}
        {assign && (
          <form action={reassignLead} className="flex gap-2 flex-1">
            <input type="hidden" name="id" value={r.id} />
            <select name="owner_id" defaultValue={r.owner_id ?? ""} className="input py-1.5 text-sm flex-1">
              <option value="">Shared pool</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button className="btn-secondary py-1.5 px-3 text-sm">Move</button>
          </form>
        )}
      </div>
    </li>
  );

  return (
    <div className="space-y-4">
      <h1 className="h1">Come-backs</h1>
      <p className="muted">A come-back house is yours. If you don&apos;t go back within {RELEASE_DAYS} days of its date, it goes to the shared pool and anyone can take it.</p>

      <div className="card">
        <h2 className="h2">Mine ({mine.length})</h2>
        {mine.length === 0 ? <p className="muted mt-1">No come-backs. Log a &quot;Come back&quot; on the Knock screen.</p> : <ul className="divide-y">{mine.map((r) => <Item key={r.id} r={r} assign={owner} />)}</ul>}
      </div>

      {owner && (
        <div className="card">
          <h2 className="h2">Other knockers&apos; ({others.length})</h2>
          {others.length === 0 ? <p className="muted mt-1">None.</p> : <ul className="divide-y">{others.map((r) => <Item key={r.id} r={r} assign />)}</ul>}
        </div>
      )}

      <div className="card">
        <h2 className="h2">Shared pool ({pool.length})</h2>
        <p className="muted">Nobody followed up in time. Take one and it&apos;s yours, due today.</p>
        {pool.length === 0 ? <p className="muted mt-1">Pool is empty.</p> : <ul className="divide-y">{pool.map((r) => <Item key={r.id} r={r} take assign={owner} />)}</ul>}
      </div>
    </div>
  );
}
