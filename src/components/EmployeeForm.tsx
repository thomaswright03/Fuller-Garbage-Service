"use client";
import { useActionState, useState } from "react";
import { saveEmployee } from "@/app/actions";

type Emp = { id?: number; name?: string; username?: string; phone?: string | null; role?: string; pay_type?: string; hourly_rate?: number; per_can_rate?: number; royalty_monthly?: number; knock_first?: number | null; knock_goal?: number };
type Zone = { id: number; name: string; color: string; flat_rate: number; assigned: boolean; override: number | null };

export default function EmployeeForm({ emp, zones, isSelf }: { emp: Emp; zones: Zone[]; isSelf?: boolean }) {
  const [state, action, pending] = useActionState(saveEmployee, undefined);
  const [tab, setTab] = useState<"profile" | "commission">(emp.id ? "commission" : "profile");
  const [payType, setPayType] = useState(emp.pay_type || "per_can");
  const [role, setRole] = useState(emp.role || "employee");
  const [assigned, setAssigned] = useState<Record<number, boolean>>(Object.fromEntries(zones.map((z) => [z.id, z.assigned])));

  return (
    <form action={action} className="space-y-4">
      {emp.id && <input type="hidden" name="id" value={emp.id} />}
      <div className="grid grid-cols-2 gap-1 bg-gray-200 p-1 rounded-xl">
        <button type="button" onClick={() => setTab("profile")} className={`rounded-lg py-2 font-semibold ${tab === "profile" ? "bg-white shadow" : "text-gray-600"}`}>Profile</button>
        <button type="button" onClick={() => setTab("commission")} className={`rounded-lg py-2 font-semibold ${tab === "commission" ? "bg-white shadow" : "text-gray-600"}`}>Commission</button>
      </div>

      <div className={`card space-y-3 ${tab === "profile" ? "" : "hidden"}`}>
        <div>
          <label className="label">Name</label>
          <input name="name" className="input" required defaultValue={emp.name} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Username</label>
            <input name="username" className="input" required autoCapitalize="none" defaultValue={emp.username} />
          </div>
          <div>
            <label className="label">Phone</label>
            <input name="phone" type="tel" className="input" defaultValue={emp.phone || ""} />
          </div>
        </div>
        <div>
          <label className="label">{emp.id ? "New password (leave blank to keep)" : "Password"}</label>
          <input name="password" type="text" className="input" autoComplete="new-password" required={!emp.id} minLength={6} />
          <p className="muted mt-1">Give them this to log in. They can change it on their Me page.</p>
        </div>
        <div>
          <label className="label">Access</label>
          <select name="role" className="input" value={role} onChange={(e) => setRole(e.target.value)} disabled={isSelf || !!emp.id}>
            <option value="knocker">Door knocker: only the door knocking section</option>
            <option value="employee">Can crew: their route and pay</option>
            <option value="owner">Owner: sees everything, including money</option>
          </select>
          {isSelf && <input type="hidden" name="role" value="owner" />}
          {!isSelf && emp.id && <p className="muted mt-1">The job can&apos;t be changed once someone is set up, because it decides which login page and portal they use. If they do both jobs, use &quot;Add their other job&quot; on their page.</p>}
        </div>
      </div>

      <div className={`space-y-3 ${tab === "commission" ? "" : "hidden"}`}>
        <div className="card space-y-3">
          <h2 className="h2">Door knocking</h2>
          <div className="grid grid-cols-2 gap-3">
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
          <p className="muted">Each person can have their own plan. One-time per signup: put the amount first and 0 for monthly. Monthly royalty: put the same amount in both. Or mix, like $10 first month then $5/mo.</p>
        </div>
        <div className={`card space-y-3 ${role === "knocker" ? "hidden" : ""}`}>
          <span className="label">How do they get paid?</span>
          {[
            { v: "hourly", t: "Hourly", d: "They clock in and out on their phone." },
            { v: "per_can", t: "Per house", d: "Every house they do counts: taking cans to the curb, and bringing them back up." },
            { v: "per_zone", t: "Per zone run", d: "A set amount (Settings, $20 to start) for every zone run they finish: curb run and back-up run each count." },
            { v: "flat_zone", t: "Flat zone rate", d: "A set amount each week for each zone they cover." },
            { v: "none", t: "No pay", d: "For the owner or helpers who don't get paid." },
          ].map((o) => (
            <label key={o.v} className={`flex gap-3 rounded-xl border-2 p-3 ${payType === o.v ? "border-green-600 bg-green-50" : "border-gray-200"}`}>
              <input type="radio" name="pay_type" value={o.v} checked={payType === o.v} onChange={() => setPayType(o.v)} className="mt-1 accent-green-700" />
              <span><span className="font-semibold block">{o.t}</span><span className="muted">{o.d}</span></span>
            </label>
          ))}
          <div className={payType === "hourly" ? "" : "hidden"}>
            <label className="label">Hourly rate ($/hour)</label>
            <input name="hourly_rate" inputMode="decimal" className="input" defaultValue={emp.hourly_rate || ""} placeholder="15.00" />
          </div>
          <div className={payType === "per_can" ? "" : "hidden"}>
            <label className="label">Per house rate ($ per house)</label>
            <input name="per_can_rate" inputMode="decimal" className="input" defaultValue={emp.per_can_rate || ""} placeholder="0.50" />
          </div>
        </div>

        <div className={`card space-y-2 ${role === "knocker" ? "hidden" : ""}`}>
          <h2 className="h2">Zones they work</h2>
          {zones.length === 0 && <p className="muted">No zones yet. Draw them on the Map page.</p>}
          {zones.map((z) => (
            <div key={z.id} className="flex items-center gap-3 py-1">
              <label className="flex items-center gap-2 flex-1">
                <input type="checkbox" name={`zone_${z.id}`} checked={!!assigned[z.id]} onChange={(e) => setAssigned({ ...assigned, [z.id]: e.target.checked })} className="h-5 w-5 accent-green-700" />
                <span className="h-3 w-3 rounded-full" style={{ background: z.color }} />
                {z.name}
              </label>
              {payType === "flat_zone" && assigned[z.id] && (
                <div className="w-32">
                  <input name={`zone_rate_${z.id}`} inputMode="decimal" className="input py-2" defaultValue={z.override ?? ""} placeholder={`$${z.flat_rate}/wk`} />
                </div>
              )}
            </div>
          ))}
          {payType === "flat_zone" && zones.length > 0 && <p className="muted">Leave the amount blank to use the zone&apos;s normal weekly rate.</p>}
        </div>
      </div>

      {state?.error && <p className="text-red-700">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Saving…" : emp.id ? "Save" : "Add employee"}</button>
    </form>
  );
}
