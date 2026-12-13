import Link from "next/link";
import Icon from "@/components/Icon";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PAYMENT_METHODS, isoDate, money, prettyDate, todayISO } from "@/lib/util";
import ClientForm from "@/components/ClientForm";
import { deleteClient, deletePayment, recordPayment, setSignedBy } from "../../../actions";

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ nogeo?: string; welcome?: string }> }) {
  const me = await requireUser();
  const owner = me.role === "owner";
  const { id } = await params;
  const { nogeo, welcome } = await searchParams;
  const sql = await db();
  const [c] = await sql`select c.*, z.name as zone_name, z.color as zone_color from clients c left join zones z on z.id=c.zone_id where c.id=${Number(id)}`;
  if (!c) notFound();
  const payments = owner ? await sql`select * from payments where client_id=${c.id} order by paid_on desc, id desc limit 50` : [];
  const services = await sql`select s.*, u.name as who from services s left join users u on u.id=s.user_id where client_id=${c.id} order by service_date desc, kind limit 12`;
  const people = owner ? await sql<{ id: number; name: string }[]>`select id, name from users where active or id = ${c.signed_by ?? 0} order by name` : [];
  const paidTotal = payments.reduce((a, p) => a + Number(p.amount), 0);
  const today = todayISO();

  return (
    <div className="space-y-4">
      <Link href={owner ? "/clients" : "/customers"} className="back-link"><Icon name="arrowLeft" size={15} />{owner ? "Clients" : "Customers"}</Link>
      {welcome && <div className="animate-slide-down rounded-xl border border-green-200 bg-green-50 text-green-800 px-4 py-3 text-sm font-medium">New customer signed up. <Link href="/knock" className="underline underline-offset-2">Back to knocking</Link></div>}
      {nogeo && <div className="rounded-xl bg-amber-100 text-amber-900 p-3 text-sm">Saved, but I couldn&apos;t find that address on the map. Edit the address (add city and state) or tap the pin button while standing there.</div>}
      <div className="card">
        <div className="flex justify-between gap-2">
          <div>
            <h1 className="h1">{c.name}</h1>
            <p className="text-gray-700">{c.address}</p>
          </div>
          <span className={`pill h-fit ${c.status === "active" ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-600"}`}>{c.status}</span>
        </div>
        <div className="grid grid-cols-2 gap-y-2 mt-3 text-sm">
          <div><span className="muted">Garbage</span><div className="font-medium">{c.garbage_day || "—"}</div></div>
          <div><span className="muted">Recycling</span><div className="font-medium">{c.recycling_day || "—"}</div></div>
          <div><span className="muted">Cans</span><div className="font-medium">{c.cans}</div></div>
          <div><span className="muted">Zone</span><div className="font-medium">{c.zone_name ? <span className="pill text-white" style={{ background: c.zone_color }}>{c.zone_name}</span> : "None"}</div></div>
          {owner && <div><span className="muted">Price</span><div className="font-medium">{money(c.monthly_price)}/month</div></div>}
          {owner && <div><span className="muted">Pays with</span><div className="font-medium">{c.payment_method || "—"}{c.payment_handle ? <div className="text-gray-700">{c.payment_handle}</div> : null}</div></div>}
          <div><span className="muted">Started</span><div className="font-medium">{prettyDate(c.start_date)}</div></div>
        </div>
        {c.access_notes && <p className="mt-3 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm"><Icon name="lock" size={16} className="mt-0.5 shrink-0 text-amber-700" />{c.access_notes}</p>}
        {owner && c.notes && <p className="mt-2 text-sm text-gray-700">{c.notes}</p>}
        <div className="flex flex-wrap gap-2 mt-4">
          {c.phone && <a className="btn-secondary py-2" href={`tel:${c.phone}`}><Icon name="phone" size={16} />Call</a>}
          {c.phone && <a className="btn-secondary py-2" href={`sms:${c.phone}`}><Icon name="message" size={16} />Text</a>}
          {c.email && owner && <a className="btn-secondary py-2" href={`mailto:${c.email}`}><Icon name="note" size={16} />Email</a>}
          <a className="btn-secondary py-2" target="_blank" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(c.lat != null ? `${c.lat},${c.lng}` : c.address)}`}>🧭 Directions</a>
        </div>
      </div>

      {owner && (
        <form action={setSignedBy} className="card flex items-end gap-2">
          <input type="hidden" name="id" value={c.id} />
          <div className="flex-1">
            <label className="label">Signed up by (gets the royalty)</label>
            <select name="signed_by" defaultValue={c.signed_by ?? ""} className="input py-2">
              <option value="">Nobody</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <button className="btn-secondary py-2">Save</button>
        </form>
      )}

      {owner && (
        <div className="card space-y-3">
          <div className="flex justify-between items-baseline">
            <h2 className="h2">Payments</h2>
            <span className="muted">{money(paidTotal)} total</span>
          </div>
          <form action={recordPayment} className="grid grid-cols-2 gap-2">
            <input type="hidden" name="client_id" value={c.id} />
            <input name="amount" inputMode="decimal" className="input" placeholder="Amount $" defaultValue={c.monthly_price ? String(Number(c.monthly_price)) : ""} required />
            <input name="paid_on" type="date" className="input" defaultValue={today} />
            <select name="method" className="input" defaultValue={c.payment_method || ""}>
              {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
            <input name="note" className="input" placeholder="Note (optional)" />
            <button className="btn-primary col-span-2 py-2">+ Record payment</button>
          </form>
          <ul className="divide-y">
            {payments.map((p) => (
              <li key={p.id} className="flex justify-between items-center py-2 gap-2">
                <div>
                  <div className="font-medium">{money(p.amount)} <span className="muted">via {p.method || "?"}</span></div>
                  <div className="muted">{prettyDate(p.paid_on)}{p.note ? ` • ${p.note}` : ""}</div>
                </div>
                <form action={deletePayment}>
                  <input type="hidden" name="id" value={p.id} />
                  <button className="text-red-600 text-sm">Remove</button>
                </form>
              </li>
            ))}
            {payments.length === 0 && <li className="muted py-2">No payments yet.</li>}
          </ul>
        </div>
      )}

      <div className="card">
        <h2 className="h2">Recent service</h2>
        <ul className="divide-y mt-2">
          {services.map((s) => (
            <li key={s.id} className="flex justify-between py-2 text-sm">
              <span>{prettyDate(s.service_date)} • {s.kind === "out" ? "To curb" : "Back up"}</span>
              <span className="muted">{s.who || ""}</span>
            </li>
          ))}
          {services.length === 0 && <li className="muted py-2">Nothing logged yet.</li>}
        </ul>
      </div>

      {!owner && <p className="muted flex items-center justify-center gap-1.5"><Icon name="lock" size={14} />Only an owner can change this customer.</p>}
      {owner && (
        <details className="card">
          <summary className="h2 cursor-pointer">Edit client</summary>
          <div className="mt-4">
            <ClientForm today={today} client={{ ...c, start_date: isoDate(c.start_date), monthly_price: Number(c.monthly_price) } as never} />
            <form action={deleteClient} className="mt-4">
              <input type="hidden" name="id" value={c.id} />
              <button className="btn-danger w-full">Delete client forever</button>
            </form>
          </div>
        </details>
      )}
    </div>
  );
}
