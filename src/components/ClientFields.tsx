"use client";
import { DAYS, PAYMENT_METHODS } from "@/lib/util";
import type { ClientInit } from "./ClientForm";

/** Service + payment fields shared by the client form and the knock form. */
export default function ClientFields({ client, today, defaultPrice }: { client: ClientInit; today: string; defaultPrice?: number }) {
  return (
    <>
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
      </div>
    </>
  );
}
