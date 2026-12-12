"use client";
import { useActionState } from "react";
import AddressField from "./AddressField";
import { saveClient } from "@/app/actions";
import { DAYS, PAYMENT_METHODS } from "@/lib/util";

export type ClientInit = {
  id?: number;
  lead_id?: number | null;
  name?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  garbage_day?: string | null;
  recycling_day?: string | null;
  phone?: string | null;
  email?: string | null;
  payment_method?: string | null;
  weekly_price?: number | null;
  cans?: number | null;
  access_notes?: string | null;
  notes?: string | null;
  start_date?: string | null;
  status?: string | null;
};

export default function ClientForm({ client, today, defaultPrice }: { client: ClientInit; today: string; defaultPrice?: number }) {
  const [state, action, pending] = useActionState(saveClient, undefined);
  return (
    <form action={action} className="space-y-4">
      {client.id && <input type="hidden" name="id" value={client.id} />}
      {client.lead_id && <input type="hidden" name="lead_id" value={client.lead_id} />}
      <div className="card space-y-3">
        <div>
          <label className="label">Name (first and last)</label>
          <input name="name" className="input" required defaultValue={client.name || ""} autoComplete="off" />
        </div>
        <AddressField defaultAddress={client.address || ""} defaultLat={client.lat} defaultLng={client.lng} />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Phone</label>
            <input name="phone" type="tel" className="input" defaultValue={client.phone || ""} autoComplete="off" />
          </div>
          <div>
            <label className="label">Email</label>
            <input name="email" type="email" className="input" defaultValue={client.email || ""} autoComplete="off" />
          </div>
        </div>
      </div>

      <div className="card space-y-3">
        <h2 className="h2">Service</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Garbage day</label>
            <select name="garbage_day" className="input" defaultValue={client.garbage_day || ""} required>
              <option value="">Pick…</option>
              {DAYS.map((d) => <option key={d}>{d}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Recycling day</label>
            <select name="recycling_day" className="input" defaultValue={client.recycling_day || ""}>
              <option value="">None / same</option>
              {DAYS.map((d) => <option key={d}>{d}</option>)}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Number of cans</label>
            <input name="cans" type="number" min={1} max={10} className="input" defaultValue={client.cans ?? 2} />
          </div>
          <div>
            <label className="label">Start date</label>
            <input name="start_date" type="date" className="input" defaultValue={client.start_date || today} />
          </div>
        </div>
        <div>
          <label className="label">Where are the cans? Gate code, dogs, etc.</label>
          <textarea name="access_notes" className="input" rows={2} defaultValue={client.access_notes || ""} placeholder="Side yard, gate code 1234, friendly dog" />
        </div>
      </div>

      <div className="card space-y-3">
        <h2 className="h2">Payment</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Price a week ($)</label>
            <input name="weekly_price" inputMode="decimal" className="input" required defaultValue={client.weekly_price ?? defaultPrice ?? ""} />
          </div>
          <div>
            <label className="label">Pays with</label>
            <select name="payment_method" className="input" defaultValue={client.payment_method || ""}>
              <option value="">Pick…</option>
              {PAYMENT_METHODS.map((d) => <option key={d}>{d}</option>)}
            </select>
          </div>
        </div>
        {client.id && (
          <div>
            <label className="label">Status</label>
            <select name="status" className="input" defaultValue={client.status || "active"}>
              <option value="active">Active</option>
              <option value="paused">Paused (vacation, etc.)</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        )}
        <div>
          <label className="label">Notes</label>
          <textarea name="notes" className="input" rows={2} defaultValue={client.notes || ""} />
        </div>
      </div>

      {state?.error && <p className="text-red-700">{state.error}</p>}
      <button className="btn-primary w-full text-lg py-4" disabled={pending}>{pending ? "Saving…" : client.id ? "Save changes" : "Sign them up ✅"}</button>
    </form>
  );
}
