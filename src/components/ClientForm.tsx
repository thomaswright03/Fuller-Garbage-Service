"use client";
import { useActionState } from "react";
import AddressField from "./AddressField";
import ClientFields from "./ClientFields";
import { saveClient } from "@/app/actions";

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
  monthly_price?: number | null;
  payment_handle?: string | null;
  cans?: number | null;
  access_notes?: string | null;
  notes?: string | null;
  start_date?: string | null;
  status?: string | null;
  has_cans_photo?: boolean;
};

export default function ClientForm({ client, today, defaultPrice, returnTo, photoRequired = true }: { client: ClientInit; today: string; defaultPrice?: number; returnTo?: string; photoRequired?: boolean }) {
  const [state, action, pending] = useActionState(saveClient, undefined);
  return (
    <form action={action} className="space-y-4">
      {client.id && <input type="hidden" name="id" value={client.id} />}
      {returnTo && <input type="hidden" name="return_to" value={returnTo} />}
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
            <input name="phone" type="tel" className="input" defaultValue={client.phone || ""} autoComplete="off" required={!client.id} />
          </div>
          <div>
            <label className="label">Email</label>
            <input name="email" type="email" className="input" defaultValue={client.email || ""} autoComplete="off" />
          </div>
        </div>
      </div>

      <ClientFields client={client} today={today} defaultPrice={defaultPrice} photoRequired={photoRequired} />

      <div className="card space-y-3">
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
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Saving…" : client.id ? "Save changes" : "Sign them up"}</button>
    </form>
  );
}
