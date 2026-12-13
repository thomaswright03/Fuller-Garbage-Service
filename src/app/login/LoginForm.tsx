"use client";
import { useActionState } from "react";
import { login, setupOwner } from "../actions";

export default function LoginForm({ setup }: { setup: boolean }) {
  const [state, action, pending] = useActionState(setup ? setupOwner : login, undefined);
  return (
    <form action={action} className="space-y-4">
      {setup && (
        <>
          <div>
            <label className="label">Setup code</label>
            <input name="code" className="input" required autoComplete="off" />
          </div>
          <div>
            <label className="label">Your name</label>
            <input name="name" className="input" required />
          </div>
        </>
      )}
      <div>
        <label className="label">Username</label>
        <input name="username" className="input" required autoCapitalize="none" autoComplete="username" />
      </div>
      <div>
        <label className="label">Password</label>
        <input name="password" type="password" className="input" required autoComplete={setup ? "new-password" : "current-password"} />
      </div>
      {state?.error && <p className="animate-fade-in rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Signing in…" : setup ? "Create owner account" : "Sign in"}</button>
    </form>
  );
}
