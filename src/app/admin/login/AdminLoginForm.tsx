"use client";
import { useActionState } from "react";
import { adminSignIn } from "../actions";

export default function AdminLoginForm({ first }: { first: boolean }) {
  const [state, action, pending] = useActionState(adminSignIn, undefined);
  return (
    <form action={action} className="space-y-4">
      <div>
        <label className="label" htmlFor="a-user">Admin username</label>
        <input id="a-user" name="username" defaultValue={state?.username ?? ""} key={state?.username ?? ""} className="input" required autoCapitalize="none" autoComplete="username" />
      </div>
      <div>
        <label className="label" htmlFor="a-pass">Password{first ? " (10 characters or more)" : ""}</label>
        <input id="a-pass" name="password" type="password" className="input" required minLength={first ? 10 : undefined} autoComplete={first ? "new-password" : "current-password"} />
      </div>
      <div>
        <label className="label" htmlFor="a-pin">Owner PIN</label>
        <input id="a-pin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" required className="input text-center tracking-[0.4em]" />
      </div>
      {state?.error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Checking…" : first ? "Create admin account" : "Sign in"}</button>
    </form>
  );
}
