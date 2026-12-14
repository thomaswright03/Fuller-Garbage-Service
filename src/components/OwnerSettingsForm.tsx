"use client";
import { useActionState } from "react";
import { saveOwnerSettings } from "@/app/actions";
import type { OwnerSettings } from "@/lib/owner";

export default function OwnerSettingsForm({ s }: { s: OwnerSettings }) {
  const [state, action, pending] = useActionState(saveOwnerSettings, undefined);
  return (
    <form action={action} className="card space-y-4">
      <div><label className="label" htmlFor="bn">Business name</label><input id="bn" name="business_name" className="input" defaultValue={s.business_name} maxLength={80} required /></div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label" htmlFor="mp">Price per customer ($/month)</label><input id="mp" name="monthly_price" inputMode="decimal" className="input" defaultValue={s.monthly_price} required /></div>
        <div><div className="label">Paydays</div><div className="input bg-[var(--surface-2)] text-[var(--text-2)]">10th, 20th and last day</div><input type="hidden" name="payout_day" value={s.payout_day} /></div>
      </div>
      <div>
        <div className="label">Missed-stop alerts</div>
        <p className="text-xs text-[var(--muted)] mb-2">If a run still has stops left after this time, the dashboard shows an alert.</p>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-xs text-[var(--muted)]" htmlFor="ao">Curb run done by</label><input id="ao" name="alert_out" type="time" className="input" defaultValue={s.alert_out} required /></div>
          <div><label className="text-xs text-[var(--muted)]" htmlFor="ai">Back-up run done by</label><input id="ai" name="alert_in" type="time" className="input" defaultValue={s.alert_in} required /></div>
        </div>
      </div>
      <div>
        <div className="label">Zone rules</div>
        <p className="text-xs text-[var(--muted)] mb-2">New customers only go into a zone that has room and stays within the size limit. The rest wait in &quot;Needs a zone&quot;.</p>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-xs text-[var(--muted)]" htmlFor="zc">Most customers per zone</label><input id="zc" name="zone_cap" type="number" min={1} max={500} className="input" defaultValue={s.zone_cap} required /></div>
          <div><label className="text-xs text-[var(--muted)]" htmlFor="zm">Widest zone (miles, straight line)</label><input id="zm" name="zone_max_miles" inputMode="decimal" className="input" defaultValue={s.zone_max_miles} required /></div>
          <div><label className="text-xs text-[var(--muted)]" htmlFor="zmin">Smallest zone (houses)</label><input id="zmin" name="zone_min" inputMode="numeric" className="input" defaultValue={s.zone_min} required /></div>
          <div><label className="text-xs text-[var(--muted)]" htmlFor="zp">Crew pay per zone run ($)</label><input id="zp" name="zone_run_pay" inputMode="decimal" className="input" defaultValue={s.zone_run_pay} required /></div>
          <div><label className="text-xs text-[var(--muted)]" htmlFor="rs">A zone run is paid when this much of the zone is done (%)</label><input id="rs" name="run_done_share" type="number" min={1} max={100} className="input" defaultValue={s.run_done_share} required /></div>
          <div><label className="text-xs text-[var(--muted)]" htmlFor="ud">Days a payment can be late before the customer comes off routes</label><input id="ud" name="unpaid_off_day" type="number" min={0} max={28} className="input" defaultValue={s.unpaid_off_day} required /></div>
        </div>
      </div>
      <p className="text-xs text-[var(--muted)]">A new price applies to revenue numbers and new signups. Existing customers keep the price on their page.</p>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state?.ok && <p className="text-sm text-[var(--accent-text)]">{state.ok}</p>}
      <button disabled={pending} className="btn-primary w-full">{pending ? "Saving…" : "Save settings"}</button>
    </form>
  );
}
