"use client";
import { useActionState } from "react";
import { saveMyInfo } from "@/app/actions";
import { PAYMENT_METHODS } from "@/lib/util";

export default function MyInfoForm({ name, phone, email, method, handle }: { name: string; phone: string; email: string; method: string; handle: string }) {
  const [state, action, pending] = useActionState(saveMyInfo, undefined);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="h2">About you</h2>
      <div><label className="label" htmlFor="me-name">Name</label><input id="me-name" name="name" className="input" defaultValue={name} required /></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="me-phone">Phone</label><input id="me-phone" name="phone" inputMode="tel" className="input" defaultValue={phone} /></div>
        <div><label className="label" htmlFor="me-email">Email</label><input id="me-email" name="email" type="email" className="input" defaultValue={email} /></div>
      </div>
      <div>
        <span className="label">How you get paid (optional)</span>
        <div className="grid grid-cols-[8rem_1fr] gap-2">
          <select name="payout_method" className="input" defaultValue={method} aria-label="Payment method"><option value="">None</option>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select>
          <input name="payout_handle" className="input" defaultValue={handle} placeholder="@username or phone" aria-label="Payment handle" />
        </div>
      </div>
      {state?.error && <p className="text-sm font-medium text-red-600">{state.error}</p>}
      {state?.ok && <p className="text-sm font-medium text-[var(--accent-text)]">{state.ok}</p>}
      <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
    </form>
  );
}
