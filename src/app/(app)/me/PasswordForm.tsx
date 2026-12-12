"use client";
import { useActionState } from "react";
import { changePassword } from "../../actions";

export default function PasswordForm() {
  const [state, action, pending] = useActionState(changePassword, undefined);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="h2">Change password</h2>
      <input name="current" type="password" className="input" placeholder="Current password" autoComplete="current-password" required />
      <input name="next" type="password" className="input" placeholder="New password" autoComplete="new-password" required minLength={6} />
      {state?.error && <p className="text-red-700 text-sm">{state.error}</p>}
      {state?.ok && <p className="text-green-700 text-sm">{state.ok}</p>}
      <button className="btn-secondary w-full" disabled={pending}>Update password</button>
    </form>
  );
}
