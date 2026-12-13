"use client";
import { useState } from "react";
import ClientForm from "./ClientForm";

/** The "New customer" button; the full signup form drops down under it. */
export default function NewCustomerPanel({ today, defaultPrice, startOpen }: { today: string; defaultPrice?: number; startOpen?: boolean }) {
  const [open, setOpen] = useState(!!startOpen);
  return (
    <div className="space-y-3">
      <button type="button" onClick={() => setOpen((o) => !o)} className={open ? "btn-secondary w-full" : "btn-primary w-full"} aria-expanded={open}>
        {open ? "✕ Close" : "+ New customer"}
      </button>
      {open && (
        <div className="rounded-2xl border-2 border-green-600 bg-white p-3 shadow-lg">
          <h2 className="h2 mb-3">New customer</h2>
          <ClientForm today={today} defaultPrice={defaultPrice} client={{}} returnTo="/customers" />
        </div>
      )}
    </div>
  );
}
