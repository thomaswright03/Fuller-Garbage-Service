"use client";
import { useActionState } from "react";
import { changePassword } from "@/app/actions";
import { CardTitle } from "./ProfileHeader";

export default function PasswordForm() {
  const [state, action, pending] = useActionState(changePassword, undefined);
  return (
    <form action={action} className="card space-y-3">
      <CardTitle icon="lock">Password</CardTitle>
      <p className="text-sm text-[var(--muted)] -mt-1">At least 6 characters.</p>
      <div className="grid sm:grid-cols-2 gap-2">
      <input name="current" type="password" className="input" placeholder="Current password" autoComplete="current-password" required />
      <input name="next" type="password" className="input" placeholder="New password" autoComplete="new-password" required minLength={6} />
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm">{state?.error ? <span className="text-red-700">{state.error}</span> : state?.ok ? <span className="text-green-700">{state.ok}</span> : null}</span>
        <button className="btn-primary py-2 px-4" disabled={pending}>{pending ? "Saving…" : "Update password"}</button>
      </div>
    </form>
  );
}
