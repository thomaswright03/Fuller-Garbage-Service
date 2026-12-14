"use client";
import { useActionState } from "react";
import Icon from "./Icon";
import { unlockEditing } from "@/app/actions";

/** Shown in place of an edit form while editing is locked behind the owner PIN. */
export default function PinUnlock({ what }: { what: string }) {
  const [state, action, pending] = useActionState(unlockEditing, undefined);
  return (
    <form action={action} className="card space-y-3">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--surface-2)] text-[var(--muted)]"><Icon name="lock" size={18} /></span>
        <div><h2 className="h2">Editing is locked</h2><p className="muted">Enter the owner PIN to change {what}. It stays unlocked on this device for 15 minutes.</p></div>
      </div>
      <div className="flex gap-2">
        <input name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" required placeholder="4-digit PIN" className="input flex-1 text-center tracking-[0.4em]" aria-label="Owner PIN" />
        <button className="btn-primary px-5" disabled={pending}>{pending ? "Checking…" : "Unlock"}</button>
      </div>
      {state?.error && <p className="text-sm font-medium text-red-600">{state.error}</p>}
    </form>
  );
}
