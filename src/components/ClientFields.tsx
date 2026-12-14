"use client";
import { useState } from "react";
import { DAYS, MONTHLY_PRICE, PAYMENT_METHODS, money } from "@/lib/util";
import type { ClientInit } from "./ClientForm";
import CansPhotoField from "./CansPhotoField";

/** Service + payment fields shared by the client form and the knock form. */
/** What to ask for once a payment app is picked. Cash and Check need nothing. */
const HANDLE: Record<string, { label: string; placeholder: string; type: string }> = {
  Venmo: { label: "Venmo username", placeholder: "@their-venmo", type: "text" },
  Zelle: { label: "Zelle email or phone number", placeholder: "name@email.com or (480) 555-1234", type: "text" },
  "Cash App": { label: "Cash App $cashtag", placeholder: "$theircashtag", type: "text" },
  "Apple Pay": { label: "Apple Pay phone number", placeholder: "(480) 555-1234", type: "tel" },
  PayPal: { label: "PayPal email or username", placeholder: "name@email.com", type: "text" },
  Other: { label: "How they pay", placeholder: "Details", type: "text" },
};

export default function ClientFields({ client, today, photoRequired = true }: { client: ClientInit; today: string; defaultPrice?: number; photoRequired?: boolean }) {
  const [method, setMethod] = useState(client.payment_method || "");
  const handle = HANDLE[method];
  // A new sign-up: every house we knock is a Wednesday pickup, and the customer adds a card from the link we send.
  const signup = !client.id;
  return (
    <>
      <div className="card space-y-3">
        <h2 className="h2">Service</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Garbage day</label>
            {signup ? (
              <select name="garbage_day" className="input" defaultValue="Wednesday" required><option>Wednesday</option></select>
            ) : (
              <select name="garbage_day" className="input" defaultValue={client.garbage_day || ""} required>
                <option value="">Pick…</option>
                {DAYS.map((d) => <option key={d}>{d}</option>)}
              </select>
            )}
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
        <CansPhotoField required={photoRequired && !client.id} existing={!!client.has_cans_photo} />
      </div>


      <div className="card space-y-3">
        <h2 className="h2">Payment</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Price</label>
            <div className="input bg-[var(--surface-2)] text-[var(--text-2)]">{money(MONTHLY_PRICE)} / month</div>
          </div>
          {signup ? <p className="self-end pb-2 text-xs text-[var(--muted)]">They add their card from the link we send them.</p> : (
          <div>
            <label className="label">Pays with</label>
            <select name="payment_method" className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="">Pick…</option>
              {PAYMENT_METHODS.map((d) => <option key={d}>{d}</option>)}
            </select>
          </div>
          )}
        </div>
        {!signup && handle && (
          <div>
            <label className="label">{handle.label}</label>
            <input
              key={method}
              name="payment_handle"
              className="input"
              type={handle.type}
              inputMode={handle.type === "tel" ? "tel" : undefined}
              placeholder={handle.placeholder}
              defaultValue={method === client.payment_method ? client.payment_handle || "" : ""}
              autoComplete="off"
            />
          </div>
        )}
      </div>
    </>
  );
}
