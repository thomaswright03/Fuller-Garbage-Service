"use client";
import { useActionState } from "react";
import { savePayoutHandle } from "@/app/actions";

const METHODS = ["Venmo", "Zelle", "Cash App", "Apple Cash", "PayPal", "Cash"];

export default function PayoutHandleForm({ method, handle }: { method: string | null; handle: string | null }) {
  const [state, action, pending] = useActionState(savePayoutHandle, undefined);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="h2">How I get paid</h2>
      <div className="grid grid-cols-2 gap-2">
        <select name="payout_method" defaultValue={method || ""} className="input">
          <option value="">Pick one</option>
          {METHODS.map((m) => <option key={m}>{m}</option>)}
        </select>
        <input name="payout_handle" defaultValue={handle || ""} className="input" placeholder="@handle or phone" />
      </div>
      {state?.ok && <p className="text-green-700 text-sm">{state.ok}</p>}
      <button className="btn-secondary w-full" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
    </form>
  );
}
