"use client";
import { useState } from "react";
import ClientForm from "./ClientForm";
import Icon from "./Icon";

/** The "New customer" button; the full signup form slides open under it. */
export default function NewCustomerPanel({ today, defaultPrice, startOpen }: { today: string; defaultPrice?: number; startOpen?: boolean }) {
  const [open, setOpen] = useState(!!startOpen);
  return (
    <div className="space-y-3">
      <button type="button" onClick={() => setOpen((o) => !o)} className={open ? "btn-secondary" : "btn-primary"} aria-expanded={open}>
        <Icon name={open ? "x" : "plus"} size={17} strokeWidth={2.2} />
        {open ? "Close" : "New customer"}
      </button>
      {open && (
        <div className="card animate-slide-down p-4 md:p-5 shadow-[var(--shadow-lg)]">
          <div className="mb-4">
            <h2 className="h2">New customer</h2>
            <p className="muted">$25 a month. Fill in their details and service days.</p>
          </div>
          <ClientForm today={today} defaultPrice={defaultPrice} client={{}} returnTo="/customers" />
        </div>
      )}
    </div>
  );
}
