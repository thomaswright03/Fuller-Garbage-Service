"use client";
import { useActionState } from "react";
import Icon from "./Icon";
import { addHold, removeHold } from "@/app/actions";

type Hold = { id: number; start_date: string; end_date: string; note: string | null };
const fmt = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

/** Vacation holds: the house drops off the crew's runs for these dates. */
export default function HoldsCard({ clientId, holds, today }: { clientId: number; holds: Hold[]; today: string }) {
  const [state, action, pending] = useActionState(addHold, undefined);
  const current = holds.find((h) => h.start_date <= today && today <= h.end_date);
  return (
    <div className="card space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="h2 flex items-center gap-2"><Icon name="calendar" size={18} className="text-[var(--muted)]" />Vacation holds</h2>
        {current && <span className="pill bg-sky-500/15 text-sky-700 crew-new-chip">On hold until {fmt(current.end_date)}</span>}
      </div>
      <p className="text-sm text-[var(--muted)]">Pause pickups for a few days. The house drops off the crew&apos;s runs for those dates, then comes back on its own.</p>
      {holds.length > 0 && (
        <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
          {holds.map((h) => (
            <li key={h.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className={`h-2 w-2 rounded-full ${h.end_date < today ? "bg-[var(--border-strong)]" : "bg-sky-500"}`} />
              <span className="flex-1 min-w-0"><span className="font-medium">{fmt(h.start_date)} – {fmt(h.end_date)}</span>{h.note && <span className="text-[var(--muted)]"> · {h.note}</span>}{h.end_date < today && <span className="text-[var(--muted)]"> · past</span>}</span>
              <form action={removeHold}><input type="hidden" name="id" value={h.id} /><button className="text-sm text-[var(--muted)] hover:text-red-600">Remove</button></form>
            </li>
          ))}
        </ul>
      )}
      <form action={action} className="grid grid-cols-2 gap-2">
        <input type="hidden" name="client_id" value={clientId} />
        <div><label className="label" htmlFor="hold-from">From</label><input id="hold-from" name="start_date" type="date" className="input" defaultValue={today} min={today} required /></div>
        <div><label className="label" htmlFor="hold-to">Through</label><input id="hold-to" name="end_date" type="date" className="input" min={today} required /></div>
        <input name="note" className="input col-span-2" placeholder="Note (e.g. Out of town)" maxLength={200} />
        {state?.error && <p className="col-span-2 text-sm text-red-600">{state.error}</p>}
        {state?.ok && <p className="col-span-2 text-sm text-[var(--accent-text)]">{state.ok}</p>}
        <button disabled={pending} className="btn-secondary col-span-2 py-2">{pending ? "Saving…" : "Add hold"}</button>
      </form>
    </div>
  );
}
