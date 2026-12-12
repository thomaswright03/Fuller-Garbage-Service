"use client";
import { useActionState } from "react";
import { login, setupOwner } from "../actions";

export default function LoginForm({ setup }: { setup: boolean }) {
  const [state, action, pending] = useActionState(setup ? setupOwner : login, undefined);
  return (
    <form action={action} className="card space-y-4">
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
      {state?.error && <p className="text-red-700 text-sm">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "…" : setup ? "Create owner account" : "Log in"}</button>
    </form>
  );
}
