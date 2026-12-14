"use client";
import { useActionState, useState } from "react";
import { saveMyPlans } from "@/app/actions";
import Icon from "@/components/Icon";

type P = { pay_type: string; hourly_rate: number; per_can_rate: number; knock_first: number | null; royalty_monthly: number; runPay: number };

/** Owner Profile: your own can crew profile and door knocker profile (how you're paid when you do that work). */
export default function PlansForm(p: P) {
  const [state, action, pending] = useActionState(saveMyPlans, undefined);
  const [tab, setTab] = useState<"crew" | "knock">("crew");
  const [pay, setPay] = useState(p.pay_type === "flat_zone" ? "per_zone" : p.pay_type);
  const opt = (v: string, t: string) => (
    <button key={v} type="button" onClick={() => setPay(v)} aria-pressed={pay === v}
      className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${pay === v ? "border-transparent bg-[var(--accent)] text-white" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>{t}</button>
  );
  return (
    <form action={action} className="card space-y-3">
      <input type="hidden" name="pay_type" value={pay} />
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--surface-2)] p-1 text-sm">
        {([["crew", "Can crew profile", "truck"], ["knock", "Door knocker profile", "door"]] as const).map(([v, l, ic]) => (
          <button key={v} type="button" onClick={() => setTab(v)} aria-pressed={tab === v}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-semibold ${tab === v ? "bg-[var(--surface)] shadow-sm" : "text-[var(--muted)]"}`}><Icon name={ic} size={15} />{l}</button>
        ))}
      </div>
      <div className={tab === "crew" ? "space-y-3" : "hidden"}>
        <p className="text-sm text-[var(--muted)]">What you earn for crew work you do yourself (Work as me → Can Crew), same as an employee.</p>
        <div className="flex flex-wrap gap-2">{opt("per_zone", "Per zone run")}{opt("per_can", "Per house")}{opt("hourly", "Hourly")}{opt("none", "Not paid")}</div>
        {pay === "per_zone" && <p className="text-sm text-[var(--muted)]">Zone runs pay <b className="text-[var(--text)]">${p.runPay}</b> each (Settings).</p>}
        <div className={pay === "per_can" ? "" : "hidden"}><label className="label" htmlFor="pl-house">$ per house</label><input id="pl-house" name="per_can_rate" inputMode="decimal" className="input" defaultValue={p.per_can_rate || ""} placeholder="1.00" /></div>
        <div className={pay === "hourly" ? "" : "hidden"}><label className="label" htmlFor="pl-hour">$ per hour</label><input id="pl-hour" name="hourly_rate" inputMode="decimal" className="input" defaultValue={p.hourly_rate || ""} placeholder="18.00" /></div>
      </div>
      <div className={tab === "knock" ? "space-y-3" : "hidden"}>
        <p className="text-sm text-[var(--muted)]">What you earn for customers you sign yourself (Work as me → Door Knocker), same as a door knocker.</p>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="pl-first">$ per new customer</label><input id="pl-first" name="knock_first" inputMode="decimal" className="input" defaultValue={p.knock_first ?? p.royalty_monthly ?? 0} /></div>
          <div><label className="label" htmlFor="pl-month">Then $ per month they stay</label><input id="pl-month" name="royalty_monthly" inputMode="decimal" className="input" defaultValue={p.royalty_monthly ?? 0} /></div>
        </div>
      </div>
      {state?.error && <p className="text-sm font-medium text-red-600">{state.error}</p>}
      {state?.ok && <p className="text-sm font-medium text-[var(--accent-text)]">{state.ok}</p>}
      <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save pay"}</button>
    </form>
  );
}
