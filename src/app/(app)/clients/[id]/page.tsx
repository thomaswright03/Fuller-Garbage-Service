import Link from "next/link";
import Icon from "@/components/Icon";
import Avatar from "@/components/Avatar";
import { notFound, redirect } from "next/navigation";
import { isOwnerSide, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PAYMENT_METHODS, isoDate, money, prettyDate, todayISO } from "@/lib/util";
import ClientForm from "@/components/ClientForm";
import CansPhotoCard from "@/components/CansPhotoCard";
import HoldsCard from "@/components/HoldsCard";
import PortalCard from "@/components/PortalCard";
import DeleteCustomer from "@/components/DeleteCustomer";
import EraseCustomer from "@/components/EraseCustomer";
import PinUnlock from "@/components/PinUnlock";
import { editUnlocked } from "@/lib/pin";
import { cancelClient, deletePayment, restoreClient, recordPayment, resolveProblem, setSignedBy } from "../../../actions";

export const metadata = { title: "Customer" };

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ nogeo?: string; welcome?: string; autopay_stuck?: string; twin?: string }> }) {
  const me = await requireUser();
  if (me.role === "employee") redirect("/crew");
  const owner = me.role === "owner";
  const { id } = await params;
  const { nogeo, welcome, autopay_stuck, twin } = await searchParams;
  const sql = await db();
  const [c] = await sql`select c.*, z.name as zone_name, z.color as zone_color, su.name as signer from clients c left join zones z on z.id=c.zone_id left join users su on su.id=c.signed_by where c.id=${Number(id)}`;
  if (!c) notFound();
  const payments = owner ? await sql`select * from payments where client_id=${c.id} order by paid_on desc, id desc limit 50` : [];
  const services = await sql`select s.*, u.name as who from services s left join users u on u.id=s.user_id where client_id=${c.id} order by service_date desc, kind limit 12`;
  const people = owner ? await sql<{ id: number; name: string }[]>`select id, name from users where active or id = ${c.signed_by ?? 0} order by name` : [];
  const portal = await isOwnerSide();
  const [acct] = owner ? await sql<{ created_at: Date | null; last_login_at: Date | null }[]>`select created_at, last_login_at from customer_accounts where client_id=${c.id}` : [];
  const unlocked = owner && (await editUnlocked(me.id));
  const holds = owner ? await sql<{ id: number; start_date: string; end_date: string; note: string | null }[]>`select id, to_char(start_date,'YYYY-MM-DD') as start_date, to_char(end_date,'YYYY-MM-DD') as end_date, note from customer_holds where client_id=${c.id} order by start_date desc limit 10` : [];
  const problems = owner ? await sql<{ id: number; kind: string; note: string | null; status: string; created_at: Date; who: string | null }[]>`select p.id, p.kind, p.note, p.status, p.created_at, u.name as who from problem_reports p left join users u on u.id=p.user_id where p.client_id=${c.id} order by p.created_at desc limit 10` : [];
  const paidTotal = payments.reduce((a, p) => a + Number(p.amount), 0);
  const today = todayISO();
  const facts: { icon: Parameters<typeof Icon>[0]["name"]; label: string; value: React.ReactNode }[] = [
    { icon: "bin", label: "Garbage day", value: c.garbage_day || "—" },
    { icon: "repeat", label: "Recycling day", value: c.recycling_day || "—" },
    { icon: "clipboard", label: "Cans", value: c.cans },
    { icon: "map", label: "Zone", value: c.zone_name ? <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: c.zone_color }} />{c.zone_name}</span> : "None" },
    { icon: "calendar", label: "Started", value: prettyDate(c.start_date) },
    ...(c.signer ? [{ icon: "user" as const, label: "Signed up by", value: c.signer }] : []),
    ...(owner ? [
      { icon: "dollar" as const, label: "Price", value: `${money(c.monthly_price)}/month` },
      { icon: "sparkle" as const, label: "Pays with", value: <>{c.payment_method || "—"}{c.payment_handle ? <span className="text-[var(--muted)] font-normal"> · {c.payment_handle}</span> : null}</> },
    ] : []),
  ];

  return (
    <div className="space-y-4 max-w-2xl mx-auto w-full">
      <Link href={portal ? "/owner/customers" : owner ? "/clients" : "/customers"} className="back-link"><Icon name="arrowLeft" size={15} />{owner && !portal ? "Clients" : "Customers"}</Link>
      {welcome && <div className="animate-slide-down rounded-xl border border-green-200 bg-green-50 text-green-800 px-4 py-3 text-sm font-medium">New customer signed up. <Link href="/knock" className="underline underline-offset-2">Back to knocking</Link></div>}
      {c.deleted_at && <p role="status" className="rounded-xl border border-amber-500/60 bg-amber-500/10 px-3 py-2.5 text-sm font-medium">Deleted {prettyDate(c.deleted_at)}. Hidden from your lists and routes. Their details are kept until you erase them for good.</p>}
      {twin && <p role="status" className="rounded-xl border border-amber-500/60 bg-amber-500/10 px-3 py-2.5 text-sm font-medium">Brought back as cancelled, because this house was signed up again while they were deleted. Only one customer per house can be active.</p>}
      {autopay_stuck && <p role="alert" className="rounded-xl border border-red-500/50 bg-red-500/10 px-3 py-2.5 text-sm font-medium">Not deleted. Stripe wouldn&apos;t turn this customer&apos;s autopay off, and deleting them now would leave their card being charged. Try again in a minute, or cancel the subscription in Stripe first.</p>}
      {nogeo && <div className="rounded-xl bg-amber-100 text-amber-900 p-3 text-sm">Saved, but I couldn&apos;t find that address on the map. Edit the address (add city and state) or tap the pin button while standing there.</div>}
      <div className="card p-0 overflow-hidden">
        <div className="flex items-start gap-3 sm:gap-4 p-4 sm:p-5">
          <Avatar name={c.name} className="h-12 w-12 sm:h-14 sm:w-14 text-base sm:text-lg font-semibold bg-[var(--accent-soft)] text-[var(--accent-text)]" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight truncate">{c.name}</h1>
              <span className={`pill text-xs capitalize ${c.status === "active" ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-600"}`}>{c.status}</span>
            </div>
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-[var(--text-2)]"><Icon name="pin" size={14} className="shrink-0 text-[var(--muted)]" /><span className="truncate">{c.address}</span></p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 px-4 sm:px-5 pb-4">
          <a className="btn-secondary py-1.5 text-sm" target="_blank" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(c.lat != null ? `${c.lat},${c.lng}` : c.address)}`}><Icon name="navigate" size={15} />Directions</a>
          {c.phone && <a className="btn-secondary py-1.5 text-sm" href={`tel:${c.phone}`}><Icon name="phone" size={15} />Call</a>}
          {c.phone && <a className="btn-secondary py-1.5 text-sm" href={`sms:${c.phone}`}><Icon name="message" size={15} />Text</a>}
          {c.email && owner && <a className="btn-secondary py-1.5 text-sm" href={`mailto:${c.email}`}><Icon name="note" size={15} />Email</a>}
        </div>
        <dl className="grid grid-cols-2 sm:grid-cols-3 py-1.5 border-t border-[var(--border)] bg-[var(--surface-2)]">
          {facts.map((f) => (
            <div key={f.label} className="flex items-start gap-2.5 px-4 sm:px-5 py-2.5">
              <Icon name={f.icon} size={16} className="mt-0.5 shrink-0 text-[var(--muted)]" />
              <div className="min-w-0">
                <dt className="text-xs text-[var(--muted)]">{f.label}</dt>
                <dd className="text-sm font-medium truncate">{f.value}</dd>
              </div>
            </div>
          ))}
        </dl>
        {(c.access_notes || (owner && c.notes)) && (
          <div className="space-y-2 p-4 sm:px-5 border-t border-[var(--border)]">
            {c.access_notes && <p className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm"><Icon name="lock" size={16} className="mt-0.5 shrink-0 text-amber-700" />{c.access_notes}</p>}
            {owner && c.notes && <p className="flex gap-2 text-sm text-[var(--text-2)]"><Icon name="note" size={16} className="mt-0.5 shrink-0 text-[var(--muted)]" />{c.notes}</p>}
          </div>
        )}
      </div>

      <CansPhotoCard clientId={c.id} photo={c.cans_photo ?? null} canEdit={owner} />

      {owner && c.status !== "cancelled" && <PortalCard clientId={c.id} hasAccount={!!acct} lastLogin={acct?.last_login_at ? prettyDate(acct.last_login_at) : null} sentAt={c.welcome_sent_at ? prettyDate(c.welcome_sent_at) : null} autopay={!!c.stripe_subscription_id} hasEmail={!!c.email} hasPhone={!!c.phone} locked={!unlocked} />}

      {owner && c.status !== "cancelled" && <HoldsCard clientId={c.id} holds={holds} today={today} />}

      {owner && problems.length > 0 && (
        <div className="card space-y-2">
          <h2 className="h2 flex items-center gap-2"><Icon name="flag" size={18} className="text-[var(--muted)]" />Problems reported</h2>
          <ul className="divide-y divide-[var(--border)]">
            {problems.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
                <span className={`h-2 w-2 rounded-full ${p.status === "open" ? "bg-amber-500" : "bg-[var(--border-strong)]"}`} />
                <span className="flex-1 min-w-0"><span className="font-medium">{p.kind}</span>{p.note && <span className="text-[var(--muted)]"> · {p.note}</span>}<span className="block text-xs text-[var(--muted)]">{prettyDate(p.created_at)}{p.who ? ` · ${p.who}` : ""} · {p.status}</span></span>
                {p.status === "open" && <form action={resolveProblem}><input type="hidden" name="id" value={p.id} /><button className="text-sm font-semibold text-[var(--accent-text)]">Resolve</button></form>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {owner && unlocked && (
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
        <h2 className="h2 flex items-center gap-2"><Icon name="truck" size={18} className="text-[var(--muted)]" />Recent service</h2>
        <ul className="divide-y divide-[var(--border)] mt-2">
          {services.map((s) => (
            <li key={s.id} className="flex justify-between py-2 text-sm">
              <span>{prettyDate(s.service_date)} • {s.kind === "out" ? "To curb" : "Back up"}{s.status === "skipped" ? ` • skipped${s.skip_reason ? `: ${s.skip_reason}` : ""}` : ""}</span>
              <span className="muted">{s.who || ""}</span>
            </li>
          ))}
          {services.length === 0 && <li className="py-6 text-center text-sm text-[var(--muted)]">No pickups logged yet. They&apos;ll show here once the crew takes the cans out.</li>}
        </ul>
      </div>

      {!owner && <p className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--muted)]"><Icon name="lock" size={14} className="shrink-0" />Only an owner can change this customer.</p>}
      {owner && !unlocked && <PinUnlock what="this customer's details" />}
      {owner && unlocked && c.deleted_at && (
        <section className="card space-y-3" aria-labelledby="deleted-customer">
          <div><h2 className="h2" id="deleted-customer">Deleted customer</h2><p className="muted">Bring them back the way they were, or erase everything about them. Erasing can&apos;t be undone: use it when a customer asks to be removed, or for a test entry.</p></div>
          <form action={restoreClient}><input type="hidden" name="id" value={c.id} /><button className="btn-primary w-full">Bring {c.name} back</button></form>
          <EraseCustomer id={c.id} name={c.name} />
        </section>
      )}
      {owner && unlocked && !c.deleted_at && (
        <details className="card">
          <summary className="h2 cursor-pointer">Edit customer</summary>
          <div className="mt-4">
            <ClientForm today={today} client={{ ...c, cans_photo: undefined, has_cans_photo: !!c.cans_photo, start_date: isoDate(c.start_date), monthly_price: Number(c.monthly_price) } as never} />
            <form action={cancelClient} className="mt-4">
              <input type="hidden" name="id" value={c.id} />
              {c.status === "cancelled" && <input type="hidden" name="undo" value="1" />}
              <button className="btn-secondary w-full">{c.status === "cancelled" ? "Reactivate customer" : "Cancel service (keeps their history)"}</button>
            </form>
            <DeleteCustomer id={c.id} name={c.name} />
          </div>
        </details>
      )}
    </div>
  );
}
