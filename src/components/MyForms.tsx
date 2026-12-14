"use client";
import Link from "next/link";
import { useActionState } from "react";
import { changeCustomerPassword, customerLogin, requestReset, setPassword, startCheckout, stopAutopay, type MyState } from "@/app/my/actions";
import { confirmSubmit } from "@/components/Ask";

function Note({ state }: { state: MyState }) {
  if (state?.error) return <p role="alert" className="animate-fade-in rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>;
  if (state?.ok) return <p role="status" className="animate-fade-in rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">{state.ok}</p>;
  return null;
}

export function MyLoginForm() {
  const [state, action, pending] = useActionState(customerLogin, undefined);
  return (
    <form action={action} className="space-y-4">
      <div>
        <label className="label" htmlFor="my-user">Email or phone number</label>
        <input id="my-user" name="username" className="input" required autoCapitalize="none" autoCorrect="off" autoComplete="username" inputMode="email" />
      </div>
      <div>
        <div className="flex items-baseline justify-between"><label className="label" htmlFor="my-pass">Password</label><Link href="/my/forgot" className="text-xs font-semibold text-[var(--accent-text)]">Forgot password?</Link></div>
        <input id="my-pass" name="password" type="password" className="input" required autoComplete="current-password" />
      </div>
      <Note state={state} />
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}

export function MyForgotForm() {
  const [state, action, pending] = useActionState(requestReset, undefined);
  return (
    <form action={action} className="space-y-4">
      <div>
        <label className="label" htmlFor="my-user">Email or phone number</label>
        <input id="my-user" name="username" className="input" required autoCapitalize="none" autoCorrect="off" autoComplete="username" />
      </div>
      <Note state={state} />
      {!state?.ok && <button className="btn-primary w-full" disabled={pending}>{pending ? "Sending…" : "Email me a link"}</button>}
    </form>
  );
}

export function MyStartForm({ token, username, welcome, card, price }: { token: string; username: string; welcome: boolean; card: boolean; price?: string }) {
  const [state, action, pending] = useActionState(setPassword, undefined);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      {/* Lets the phone's password manager save the right username. */}
      <input type="text" name="username" value={username} readOnly autoComplete="username" className="hidden" />
      <div>
        <label className="label" htmlFor="my-new">{welcome ? "Choose a password" : "New password"}</label>
        <input id="my-new" name="password" type="password" className="input" required minLength={8} autoComplete="new-password" />
        <p className="mt-1 text-xs text-[var(--muted)]">At least 8 characters.</p>
      </div>
      <div>
        <label className="label" htmlFor="my-again">Type it again</label>
        <input id="my-again" name="again" type="password" className="input" required minLength={8} autoComplete="new-password" />
      </div>
      {welcome && card && (
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-3 text-sm">
          <input type="checkbox" name="autopay" value="1" defaultChecked className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]" />
          <span><b>Put my card on autopay</b><br /><span className="text-[var(--muted)]">{price ? `${price} today, then ${price} on this day each month.` : "Charged today, then on this day each month."} Turn it off any time. Leave this unticked to pay just this month.</span></span>
        </label>
      )}
      <Note state={state} />
      <button className="btn-primary w-full" disabled={pending}>{pending ? "One moment…" : "Continue"}</button>
      {welcome && card && <p className="text-center text-xs text-[var(--muted)]">Next: pay with your card on Stripe&apos;s secure page.</p>}
    </form>
  );
}

/** Buttons that send the customer to Stripe. autopay "both" shows the autopay button first and a pay-once button under it. */
export function MyPayButtons({ show, price, month }: { show: "both" | "once" | "autopay"; price: string; month: string }) {
  const [state, action, pending] = useActionState(startCheckout, undefined);
  return (
    <form action={action} className="space-y-2">
      {show === "both" && <button name="autopay" value="1" className="btn-primary w-full h-12 text-base" disabled={pending}>{pending ? "Opening…" : `Pay ${price} and turn on autopay`}</button>}
      {show === "both" && <button name="autopay" value="0" className="btn-secondary w-full" disabled={pending}>Pay just {month}</button>}
      {show === "once" && <button name="autopay" value="0" className="btn-primary w-full h-12 text-base" disabled={pending}>{pending ? "Opening…" : `Pay ${price} now`}</button>}
      {show === "autopay" && <button name="autopay" value="1" className="btn-primary w-full" disabled={pending}>{pending ? "Opening…" : "Turn on autopay"}</button>}
      <Note state={state} />
    </form>
  );
}

export function MyStopAutopay() {
  const [state, action, pending] = useActionState(stopAutopay, undefined);
  return (
    <form action={action} className="space-y-2" onSubmit={confirmSubmit("Turn autopay off? You'll pay each month yourself.", { yes: "Turn autopay off" })}>
      {!state?.ok && <button className="text-sm font-semibold text-[var(--muted)] underline underline-offset-2 hover:text-[var(--text)]" disabled={pending}>{pending ? "Turning off…" : "Turn autopay off"}</button>}
      <Note state={state} />
    </form>
  );
}

export function MyPasswordForm() {
  const [state, action, pending] = useActionState(changeCustomerPassword, undefined);
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <input name="current" type="password" className="input" placeholder="Current password" aria-label="Current password" autoComplete="current-password" required />
        <input name="next" type="password" className="input" placeholder="New password (8 or more)" aria-label="New password" autoComplete="new-password" required minLength={8} />
      </div>
      <Note state={state} />
      <button className="btn-secondary w-full sm:w-auto" disabled={pending}>{pending ? "Saving…" : "Change password"}</button>
    </form>
  );
}
