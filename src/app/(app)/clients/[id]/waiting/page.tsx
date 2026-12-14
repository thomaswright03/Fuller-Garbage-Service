import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { customerById } from "@/lib/customer";
import { emailOn, smsOn } from "@/lib/notify";
import { money } from "@/lib/util";
import Icon from "@/components/Icon";
import WaitingPoll from "./WaitingPoll";
import ResendLink from "./ResendLink";

export const metadata = { title: "Waiting for payment" };

/**
 * Where a door knocker lands right after a sign-up: it keeps them at the door until the customer has opened
 * their link, picked a password and paid. It checks by itself every few seconds and turns green when they pay.
 */
export default async function WaitingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ nogeo?: string }> }) {
  const me = await requireUser();
  if (me.role === "employee") redirect("/crew");
  const { id } = await params;
  const { nogeo } = await searchParams;
  const sql = await db();
  const [c] = await sql<{ id: number; name: string; phone: string | null; email: string | null; signed_by: number | null; sent: Date | null; autopay: boolean; has_account: boolean; paid: number | null }[]>`
    select c.id, c.name, c.phone, c.email, c.signed_by, c.welcome_sent_at as sent, c.stripe_subscription_id is not null as autopay,
      exists (select 1 from customer_accounts a where a.client_id = c.id) as has_account,
      (select sum(p.amount)::float from payments p where p.client_id = c.id) as paid
    from clients c where c.id = ${Number(id)} and c.deleted_at is null`;
  if (!c) notFound();
  // Only the person who signed them up (or an owner) waits on this customer.
  if (me.role !== "owner" && c.signed_by !== me.id) redirect("/knock");
  const price = (await customerById(c.id))?.price ?? 0;
  const first = c.name.trim().split(/\s+/)[0] || "the customer";
  const paid = (c.paid ?? 0) > 0;
  const canSend = (!!c.phone && smsOn()) || (!!c.email && emailOn());
  const where = [c.phone && smsOn() ? `a text to ${c.phone}` : null, c.email && emailOn() ? `an email to ${c.email}` : null].filter(Boolean).join(" and ");
  const steps: { done: boolean; title: string; hint: string }[] = [
    { done: !!c.sent, title: c.sent ? "Link sent" : canSend ? "Sending their link" : "Link not sent", hint: c.sent || canSend ? `We sent ${where}. Ask them to open it now.` : "Texts and emails are switched off, so no link went out. Tell an owner." },
    { done: c.has_account || paid, title: "They pick a password", hint: "The link opens their account. It takes a few seconds." },
    { done: paid, title: `They pay ${money(price)} by card`, hint: c.autopay ? "Autopay is on for next month too." : "Their card screen opens right after the password." },
  ];
  return (
    <div className="mx-auto w-full max-w-md space-y-4">
      {nogeo && <div className="rounded-xl bg-amber-100 text-amber-900 p-3 text-sm">Saved, but I couldn&apos;t find that address on the map. An owner can fix the address later.</div>}
      <div className={`card space-y-4 text-center ${paid ? "border-green-500/60" : ""}`} role="status" aria-live="polite">
        <span className={`mx-auto grid h-16 w-16 place-items-center rounded-full ${paid ? "bg-green-600 text-white" : "bg-[var(--accent-soft)] text-[var(--accent-text)]"}`}>
          {paid ? <Icon name="check" size={30} /> : <span className="h-4 w-4 rounded-full bg-[var(--accent)] animate-pulse" />}
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{paid ? `${first} paid` : `Waiting for ${first} to pay`}</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">{paid ? `${money(c.paid)} came in. This sign-up is finished.` : "Stay at the door until this turns green. This page checks by itself."}</p>
        </div>
        <ol className="space-y-2 text-left">
          {steps.map((s, i) => (
            <li key={i} className="flex items-start gap-3 rounded-xl border border-[var(--border)] px-3 py-2.5">
              <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${s.done ? "bg-green-600 text-white" : "bg-[var(--border)] text-[var(--muted)]"}`}>{s.done ? <Icon name="check" size={14} /> : i + 1}</span>
              <span className="min-w-0"><span className="block text-sm font-semibold">{s.title}</span><span className="block text-sm text-[var(--muted)] break-words">{s.hint}</span></span>
            </li>
          ))}
        </ol>
        {paid
          ? <Link href="/knock" className="btn-primary w-full text-center">Back to knocking</Link>
          : <><WaitingPoll />{canSend && <ResendLink clientId={c.id} />}</>}
      </div>
      {!paid && <p className="text-center text-sm"><Link href="/knock" className="text-[var(--muted)] underline underline-offset-2">They&apos;ll pay later. Keep knocking</Link></p>}
    </div>
  );
}
