"use client";
import { useActionState, useState } from "react";
import { saveEmployee } from "@/app/actions";
import { PAYMENT_METHODS } from "@/lib/util";

type Emp = { id?: number; name?: string; first_name?: string | null; last_name?: string | null; username?: string; phone?: string | null; email?: string | null; payout_method?: string | null; payout_handle?: string | null; hired_on?: string | null; role?: string; pay_type?: string; hourly_rate?: number; per_can_rate?: number; royalty_monthly?: number; knock_first?: number | null; knock_goal?: number };
type Zone = { id: number; name: string; color: string; flat_rate: number; assigned: boolean; override: number | null };

const PAY = [
  { v: "per_zone", t: "Per zone run", d: "A set amount (in Settings, $20 to start) for every zone run they finish. The curb run and the back-up run each count." },
  { v: "per_can", t: "Per house", d: "Every house they do counts: taking cans to the curb, and bringing them back up." },
  { v: "hourly", t: "Hourly", d: "They clock in and out on their phone." },
  { v: "flat_zone", t: "Flat zone rate", d: "A set amount each week for each zone they cover." },
  { v: "none", t: "No pay", d: "For helpers who don't get paid." },
];

export default function EmployeeForm({ emp, zones, isSelf }: { emp: Emp; zones: Zone[]; isSelf?: boolean }) {
  const [state, action, pending] = useActionState(saveEmployee, undefined);
  const [payType, setPayType] = useState(emp.pay_type || "per_zone");
  const [role, setRole] = useState(emp.role || "employee");
  const [method, setMethod] = useState(emp.payout_method || "");
  const [assigned, setAssigned] = useState<Record<number, boolean>>(Object.fromEntries(zones.map((z) => [z.id, z.assigned])));
  const crew = role !== "knocker";
  const knocks = role !== "employee";

  return (
    <form action={action} className="space-y-4">
      {emp.id && <input type="hidden" name="id" value={emp.id} />}

      <section className="card space-y-3">
        <h2 className="h2">Profile</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">First name</label>
            <input name="first_name" className="input" required maxLength={40} defaultValue={emp.first_name ?? emp.name ?? ""} />
          </div>
          <div>
            <label className="label">Last name</label>
            <input name="last_name" className="input" required={!emp.id} maxLength={40} defaultValue={emp.last_name ?? ""} />
          </div>
          <div>
            <label className="label">Started</label>
            <input name="hired_on" type="date" className="input" defaultValue={emp.hired_on || ""} />
          </div>
          <div>
            <label className="label">Phone</label>
            <input name="phone" type="tel" className="input" defaultValue={emp.phone || ""} />
          </div>
          <div>
            <label className="label">Email</label>
            <input name="email" type="email" className="input" defaultValue={emp.email || ""} />
          </div>
          <div>
            <label className="label">Paid by</label>
            <select name="payout_method" className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="">Not set</option>
              {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
          </div>
          <div>
            <label className="label">{method === "Zelle" || method === "Apple Pay" ? "Phone or email it goes to" : method === "Cash" || method === "Check" || !method ? "Payment handle (if any)" : `${method} handle`}</label>
            <input name="payout_handle" className="input" autoCapitalize="none" autoComplete="off" defaultValue={emp.payout_handle || ""} />
          </div>
        </div>
      </section>

      <section className="card space-y-3">
        <h2 className="h2">Sign-in</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Username</label>
            <input name="username" className="input" required autoCapitalize="none" defaultValue={emp.username} />
          </div>
          <div>
            <label className="label">{emp.id ? "New password (blank keeps the current one)" : "Password"}</label>
            <input name="password" type="text" className="input" autoComplete="new-password" required={!emp.id} minLength={6} />
          </div>
        </div>
        <p className="muted">They can change their own password on their Profile page.</p>
        <div>
          <label className="label">Job</label>
          <select name="role" className="input" value={role} onChange={(e) => setRole(e.target.value)} disabled={isSelf || !!emp.id}>
            <option value="knocker">Door knocker: the door knocking portal</option>
            <option value="employee">Can crew: the can crew portal</option>
            <option value="owner">Owner: sees everything, including money</option>
          </select>
          {isSelf && <input type="hidden" name="role" value="owner" />}
          {!isSelf && emp.id && <p className="muted mt-1">The job can&apos;t be changed once someone is set up, because it decides which sign-in page and portal they use. If they do both jobs, use the button at the top of their page to add the other one.</p>}
        </div>
      </section>

      {knocks && (
        <section className="card space-y-3">
          <h2 className="h2">Door knocking pay</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label">$ per new customer (first month)</label>
              <input name="knock_first" inputMode="decimal" className="input" defaultValue={emp.knock_first ?? emp.royalty_monthly ?? (emp.id ? 0 : 10)} />
            </div>
            <div>
              <label className="label">Then $ per month while they stay</label>
              <input name="royalty_monthly" inputMode="decimal" className="input" defaultValue={emp.royalty_monthly ?? 0} />
            </div>
            <div>
              <label className="label">Daily door goal</label>
              <input name="knock_goal" inputMode="numeric" className="input" defaultValue={emp.knock_goal ?? 30} />
            </div>
          </div>
          <p className="muted">Each person can have their own plan. One time per sign-up: put the amount first and 0 for monthly. Monthly royalty: put the same amount in both. Or mix, like $10 the first month, then $5 a month.</p>
        </section>
      )}

      {crew && (
        <section className="card space-y-3">
          <h2 className="h2">Can crew pay</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {PAY.map((o) => (
              <label key={o.v} className={`flex cursor-pointer gap-3 rounded-xl border p-3 transition-colors ${payType === o.v ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>
                <input type="radio" name="pay_type" value={o.v} checked={payType === o.v} onChange={() => setPayType(o.v)} className="mt-1 accent-[var(--accent)]" />
                <span><span className="block font-semibold">{o.t}</span><span className="muted">{o.d}</span></span>
              </label>
            ))}
          </div>
          <div className={payType === "hourly" ? "" : "hidden"}>
            <label className="label">Hourly rate ($ an hour)</label>
            <input name="hourly_rate" inputMode="decimal" className="input" defaultValue={emp.hourly_rate || ""} placeholder="15.00" />
          </div>
          <div className={payType === "per_can" ? "" : "hidden"}>
            <label className="label">Per house rate ($ per house)</label>
            <input name="per_can_rate" inputMode="decimal" className="input" defaultValue={emp.per_can_rate || ""} placeholder="0.50" />
          </div>
        </section>
      )}

      {crew && (
        <section className="card space-y-2">
          <h2 className="h2">Zones they work</h2>
          {zones.length === 0 && <p className="muted">No zones yet. Make them on the Zones page.</p>}
          <div className="grid gap-x-4 sm:grid-cols-2">
            {zones.map((z) => (
              <div key={z.id} className="flex items-center gap-3 py-1.5">
                <label className="flex flex-1 cursor-pointer items-center gap-2">
                  <input type="checkbox" name={`zone_${z.id}`} checked={!!assigned[z.id]} onChange={(e) => setAssigned({ ...assigned, [z.id]: e.target.checked })} className="h-5 w-5 accent-[var(--accent)]" />
                  <span className="h-3 w-3 rounded-full" style={{ background: z.color }} />
                  {z.name}
                </label>
                {payType === "flat_zone" && assigned[z.id] && (
                  <div className="w-28">
                    <input name={`zone_rate_${z.id}`} inputMode="decimal" className="input py-2" defaultValue={z.override ?? ""} placeholder={`$${z.flat_rate}/wk`} />
                  </div>
                )}
              </div>
            ))}
          </div>
          {payType === "flat_zone" && zones.length > 0 && <p className="muted">Leave the amount blank to use the zone&apos;s normal weekly rate.</p>}
        </section>
      )}

      {state?.error && <p className="text-sm font-medium text-red-600">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Saving…" : emp.id ? "Save changes" : "Add employee"}</button>
    </form>
  );
}
