"use client";
import { startTransition, useActionState } from "react";
import { acceptInvite } from "@/app/actions";
import { PAYMENT_METHODS } from "@/lib/util";

export default function JoinForm({ owner = false, token, name, phone, email }: { owner?: boolean; token: string; name: string; phone: string; email: string }) {
  const [state, action, pending] = useActionState(acceptInvite, undefined);
  // The owner typed one name on the invite: the first word is the first name, the rest the last name.
  const parts = name.trim().split(/\s+/);
  const first = parts[0] || "", last = parts.slice(1).join(" ");
  // Submit by hand so a mistake (like mismatched passwords) doesn't wipe what they typed.
  return (
    <form onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => action(fd)); }} className="space-y-3">
      <input type="hidden" name="token" value={token} />
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label" htmlFor="j-first">First name</label><input id="j-first" name="first_name" className="input" defaultValue={first} required maxLength={40} autoComplete="given-name" /></div>
        <div><label className="label" htmlFor="j-last">Last name</label><input id="j-last" name="last_name" className="input" defaultValue={last} required maxLength={40} autoComplete="family-name" /></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="j-phone">Phone</label><input id="j-phone" name="phone" inputMode="tel" className="input" defaultValue={phone} required autoComplete="tel" /></div>
        <div><label className="label" htmlFor="j-email">Email</label><input id="j-email" name="email" type="email" className="input" defaultValue={email} autoComplete="email" /></div>
      </div>
      {!owner && <div className="rounded-xl bg-[var(--surface-2)] p-3 space-y-2">
        <div className="text-sm font-semibold">How should we pay you?</div>
        <div className="grid grid-cols-[8rem_1fr] gap-2">
          <select name="payout_method" className="input" required defaultValue="Venmo" aria-label="Payment method">{PAYMENT_METHODS.filter((m) => m !== "Other").map((m) => <option key={m}>{m}</option>)}</select>
          <input name="payout_handle" className="input" required placeholder="@username or phone" aria-label="Payment handle" />
        </div>
      </div>}
      <div><label className="label" htmlFor="j-user">Pick a username</label><input id="j-user" name="username" className="input" required autoCapitalize="none" autoComplete="username" placeholder="e.g. jsmith" /></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="j-pw">Password</label><input id="j-pw" name="password" type="password" className="input" required minLength={6} autoComplete="new-password" /></div>
        <div><label className="label" htmlFor="j-pw2">Same password again</label><input id="j-pw2" name="password2" type="password" className="input" required minLength={6} autoComplete="new-password" /></div>
      </div>
      {state?.error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm font-medium text-red-600">{state.error}</p>}
      <button className="btn-primary w-full py-3 text-base" disabled={pending}>{pending ? "Signing you up…" : "Sign me up"}</button>
    </form>
  );
}
