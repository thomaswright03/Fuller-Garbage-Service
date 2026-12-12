"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import AddressField from "@/components/AddressField";
import { saveLead } from "../../actions";
import { addDays } from "@/lib/util";

const OPTIONS = [
  { v: "client", label: "New client! 🎉", cls: "border-green-600 bg-green-50 text-green-800" },
  { v: "come_back", label: "Come back", cls: "border-amber-500 bg-amber-50 text-amber-800" },
  { v: "not_interested", label: "Not interested", cls: "border-red-500 bg-red-50 text-red-800" },
  { v: "not_home", label: "Nobody home", cls: "border-gray-400 bg-gray-50 text-gray-700" },
];

export type LeadInit = {
  id?: number;
  address?: string;
  lat?: number | null;
  lng?: number | null;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  status?: string;
  follow_up_date?: string | null;
  notes?: string | null;
};

export default function KnockForm({ today, lead }: { today: string; lead?: LeadInit }) {
  const [state, action, pending] = useActionState(saveLead, undefined);
  const [status, setStatus] = useState(lead?.status || "");
  const [formKey, setFormKey] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.ok && !lead?.id) {
      setStatus("");
      setFormKey((k) => k + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [state, lead?.id]);

  return (
    <form key={formKey} ref={formRef} action={action} className="space-y-4">
      {state?.ok && <div className="rounded-xl bg-green-100 text-green-900 p-3 font-medium">✅ {state.ok}</div>}
      {lead?.id && <input type="hidden" name="id" value={lead.id} />}
      <div className="card space-y-4">
        <AddressField defaultAddress={lead?.address} defaultLat={lead?.lat} defaultLng={lead?.lng} autoLocate={!lead?.id} />
        <div>
          <span className="label">What happened?</span>
          <div className="grid grid-cols-2 gap-2">
            {OPTIONS.map((o) => (
              <button
                key={o.v}
                type="button"
                onClick={() => setStatus(o.v)}
                className={`rounded-xl border-2 py-4 px-2 font-semibold ${status === o.v ? o.cls + " ring-2 ring-offset-1 ring-current" : "border-gray-200 bg-white text-gray-700"}`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <input type="hidden" name="status" value={status} />
        </div>
        {status === "come_back" && (
          <div>
            <label className="label">Come back on</label>
            <input type="date" name="follow_up_date" className="input" defaultValue={lead?.follow_up_date || addDays(today, 3)} />
          </div>
        )}
      </div>

      <div className="card space-y-3">
        <div className="muted">{status === "client" ? "You'll fill in their full info on the next screen." : "Optional"}</div>
        <div>
          <label className="label">Name</label>
          <input name="name" className="input" defaultValue={lead?.name || ""} autoComplete="off" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Phone</label>
            <input name="phone" type="tel" className="input" defaultValue={lead?.phone || ""} autoComplete="off" />
          </div>
          <div>
            <label className="label">Email</label>
            <input name="email" type="email" className="input" defaultValue={lead?.email || ""} autoComplete="off" />
          </div>
        </div>
        <div>
          <label className="label">Notes</label>
          <textarea name="notes" className="input" rows={2} defaultValue={lead?.notes || ""} placeholder="e.g. talk to the wife, home after 5" />
        </div>
      </div>

      {state?.error && <p className="text-red-700">{state.error}</p>}
      <button className="btn-primary w-full text-lg py-4" disabled={pending || !status}>
        {pending ? "Saving…" : status === "client" ? "Next: client info →" : "Save knock"}
      </button>
    </form>
  );
}
