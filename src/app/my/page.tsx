import BrandLogo from "@/components/BrandLogo";
import Icon from "@/components/Icon";
import { MyPasswordForm, MyPayButtons, MyStopAutopay } from "@/components/MyForms";
import { requireCustomer, whenText } from "@/lib/customer";
import { db } from "@/lib/db";
import { purgeOldPhotos, STOP_PHOTO_HOURS } from "@/lib/photos";
import { autopayOn, monthLabel, monthPaid, nextAutopayCharge, prettyDay, renewDate, stripeOn } from "@/lib/stripe";
import { DAYS, money, todayISO } from "@/lib/util";
import { customerLogout, setUpdates } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "My cans" };

type Update = { id: number; kind: "out" | "in"; status: string; skip_reason: string | null; created_at: Date; has_photo: boolean; photo_at: Date | null };

const title = (u: Update) =>
  u.status === "done" ? (u.kind === "out" ? "Taken out to the curb" : "Brought back to their spot") : u.kind === "out" ? "Couldn't take the cans out" : "Couldn't bring the cans back";

/** A customer's home: where their cans are right now, the photo history, and their bill. */
export default async function MyHome({ searchParams }: { searchParams: Promise<{ paid?: string; card?: string }> }) {
  const me = await requireCustomer();
  const { paid: paidFlag, card } = await searchParams;
  const sql = await db();
  await purgeOldPhotos();
  const month = todayISO().slice(0, 7);
  const [paid, updates] = await Promise.all([
    monthPaid(me.id, month),
    sql<Update[]>`select id, kind, status, skip_reason, created_at, (photo is not null and coalesce(photo_at, created_at) > now() - make_interval(hours => ${STOP_PHOTO_HOURS})) as has_photo, photo_at from services where client_id = ${me.id} order by created_at desc limit 40`,
  ]);
  const latest = updates.find((u) => u.status === "done");
  const cards = stripeOn();
  const autopay = autopayOn(me);
  const cancelled = me.status === "cancelled";
  const first = me.name.trim().split(/\s+/)[0];
  const street = me.address.split(",")[0];
  // Autopay renews a month after their payment, on that same day each month.
  const nextCharge = prettyDay((autopay ? await nextAutopayCharge(me) : null) ?? renewDate(paid?.paid_on ?? todayISO()));
  const dayBefore = me.pickup_day && DAYS.includes(me.pickup_day) ? DAYS[(DAYS.indexOf(me.pickup_day) + 6) % 7] : null;
  const src = (u: Update) => `/my/photo/${u.id}?v=${new Date(u.photo_at ?? u.created_at).getTime()}`;

  return (
    <main className="min-h-dvh">
      <div className="mx-auto w-full max-w-xl space-y-4 px-4 pb-16 pt-5 page-enter">
        <header className="flex items-center gap-3">
          <BrandLogo size={40} />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">The Garbage Service</div>
            <div className="truncate text-sm text-[var(--muted)]">{street}</div>
          </div>
          <form action={customerLogout}><button className="text-sm font-semibold text-[var(--muted)] hover:text-[var(--text)]">Sign out</button></form>
        </header>

        {paidFlag === "1" && <p role="status" className="animate-slide-down rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800">Thanks, {first}! Your payment went through.{autopay ? ` Autopay is on, and your next charge is ${nextCharge}.` : ""}</p>}
        {paidFlag === "0" && <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">We couldn&apos;t confirm that payment yet. If you finished paying, it will show here in a minute.</p>}
        {card === "1" && !paid && <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">Your password is set. One step left: add your card below.</p>}

        {/* Where the cans are right now */}
        <section className="card hero-card relative overflow-hidden p-0" aria-label="Latest update">
          <div className="p-5">
            <div className="text-sm font-medium text-white/80">Hi {first}</div>
            <h1 className="mt-0.5 text-2xl font-bold tracking-tight">{latest ? (latest.kind === "out" ? "Your cans are at the curb" : "Your cans are back in their spot") : "No updates yet"}</h1>
            <p className="mt-1 text-sm text-white/85">{latest ? whenText(latest.created_at) : "The first time we take your cans out, you'll see a photo here with the time and date."}</p>
          </div>
          {latest?.has_photo && (
            <a href={src(latest)} target="_blank" rel="noreferrer" className="block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src(latest)} alt={`${title(latest)}, ${whenText(latest.photo_at ?? latest.created_at)}`} className="max-h-[420px] w-full object-cover" />
            </a>
          )}
        </section>

        {me.pickup_day && !cancelled && (
          <div className="card flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]"><Icon name="calendar" size={20} /></span>
            <div className="min-w-0 text-sm">
              <div className="font-semibold">Pickup day is {me.pickup_day}</div>
              <div className="text-[var(--muted)]">{dayBefore ? `We roll your cans out ${dayBefore} evening and bring them back after pickup.` : "We roll your cans out the evening before and bring them back after pickup."}</div>
            </div>
          </div>
        )}

        {/* Bill */}
        <section className="card space-y-3" aria-label="Your bill">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="h2">{monthLabel(month)} bill</h2>
              <p className="text-sm text-[var(--muted)]">{money(me.price)} a month.</p>
            </div>
            {paid
              ? <span className="pill bg-green-100 text-green-800"><Icon name="check" size={13} strokeWidth={2.6} />Paid</span>
              : !cancelled && !autopay && <span className="pill bg-amber-100 text-amber-800">{money(me.price)} due</span>}
          </div>
          {cancelled ? <p className="text-sm text-[var(--muted)]">Your service is cancelled, so there is nothing to pay.</p> : (
            <>
              {paid && <p className="text-sm text-[var(--text-2)]">Paid {new Date(paid.paid_on + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}{paid.method ? ` by ${paid.method === "Card" ? "card" : paid.method}` : ""}. Thank you!</p>}
              {autopay && (
                <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-sm">
                  <div className="flex items-center gap-2 font-semibold"><Icon name="repeat" size={16} className="text-[var(--accent-text)]" />Autopay is on</div>
                  <p className="text-[var(--muted)]">Your card is charged {money(me.price)} each month. Next charge: {nextCharge}.</p>
                  <MyStopAutopay />
                </div>
              )}
              {cards && !paid && !autopay && <MyPayButtons show="both" price={money(me.price)} month={monthLabel(month).split(" ")[0]} />}
              {cards && paid && !autopay && (
                <div className="space-y-2 border-t border-[var(--border)] pt-3">
                  <p className="text-sm text-[var(--muted)]">Never think about it again: put your card on autopay and it&apos;s charged {money(me.price)} each month, starting {nextCharge}. Nothing is charged today.</p>
                  <MyPayButtons show="autopay" price={money(me.price)} month="" />
                </div>
              )}
              {!cards && !paid && <p className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-sm text-[var(--text-2)]">Paying by card here is coming soon. For now, pay the way you set up when you signed up, and it will show as paid here.</p>}
              {cards && <p className="flex items-center gap-1.5 text-xs text-[var(--muted)]"><Icon name="lock" size={12} />Card payments are handled by Stripe. We never see your card number.</p>}
            </>
          )}
        </section>

        {/* History */}
        <section className="space-y-2" aria-label="Updates">
          <h2 className="h2 px-1">Updates</h2>
          {updates.length === 0 && <p className="card text-center text-sm text-[var(--muted)]">Nothing yet. Each time your cans go out or come back, it shows up here.</p>}
          {updates.length > 0 && (
            <ul className="card divide-y divide-[var(--border)] p-0 overflow-hidden">
              {updates.map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-3.5 py-3">
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${u.status === "done" ? "bg-[var(--accent-soft)] text-[var(--accent-text)]" : "bg-amber-100 text-amber-800"}`}>
                    <Icon name={u.status !== "done" ? "skip" : u.kind === "out" ? "arrowDown" : "arrowUp"} size={17} strokeWidth={2.2} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold leading-snug">{title(u)}</div>
                    <div className="text-sm text-[var(--muted)]">{whenText(u.created_at)}{u.status !== "done" && u.skip_reason && u.skip_reason !== "Other" ? ` · ${u.skip_reason}` : ""}</div>
                  </div>
                  {u.has_photo && (
                    <a href={src(u)} target="_blank" rel="noreferrer" aria-label={`Open the photo from ${whenText(u.photo_at ?? u.created_at)}`} className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-[var(--border)]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src(u)} alt="" loading="lazy" className="h-full w-full object-cover" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Account */}
        <section className="card space-y-4" aria-label="Your account">
          <h2 className="h2">Your account</h2>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-[var(--muted)]">Name</dt><dd className="truncate font-medium">{me.name}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[var(--muted)]">Address</dt><dd className="truncate font-medium">{street}</dd></div>
            {me.email && <div className="flex justify-between gap-3"><dt className="text-[var(--muted)]">Email</dt><dd className="truncate font-medium">{me.email}</dd></div>}
            {me.phone && <div className="flex justify-between gap-3"><dt className="text-[var(--muted)]">Phone</dt><dd className="truncate font-medium">{me.phone}</dd></div>}
          </dl>
          {me.email && (
            <form action={setUpdates} className="flex items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
              <div className="min-w-0 text-sm"><div className="font-semibold">Email me updates</div><div className="text-[var(--muted)]">{me.notify_email ? "On: a photo each time your cans go out and come back." : "Off: updates only show here."}</div></div>
              <input type="hidden" name="on" value={me.notify_email ? "0" : "1"} />
              <button className="btn-secondary shrink-0 py-2" aria-pressed={me.notify_email}>{me.notify_email ? "Turn off" : "Turn on"}</button>
            </form>
          )}
          <div className="space-y-2 border-t border-[var(--border)] pt-3">
            <div className="text-sm font-semibold">Password</div>
            <MyPasswordForm />
          </div>
        </section>
      </div>
    </main>
  );
}
