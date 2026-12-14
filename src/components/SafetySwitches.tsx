"use client";
import { useState, useTransition } from "react";
import { flipSwitch } from "@/app/actions";

type Row = { key: string; name: string; on: string; off: string; stopped: boolean; changed: string | null };

/** Owner Settings: three stop switches. Each works the moment it's tapped; no new deploy is needed. */
export default function SafetySwitches({ rows, locked }: { rows: Row[]; locked: boolean }) {
  const [state, setState] = useState(rows);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState<string | null>(null);
  const flip = (r: Row) => start(async () => {
    setErr("");
    setNote("");
    setAsking(null);
    try {
      const res = await flipSwitch(r.key, !r.stopped);
      if (res.error) return setErr(res.error);
      if (res.note) setNote(res.note);
      setState((s) => s.map((x) => (x.key === r.key ? { ...x, stopped: !r.stopped, changed: "just now, by you" } : x)));
    } catch {
      setErr("That didn't save. Check your signal and try again.");
    }
  });
  return (
    <div className="space-y-3">
      {state.map((r) => (
        <div key={r.key} className={`rounded-xl border p-3 ${r.stopped ? "border-red-500/50 bg-red-500/10" : "border-[var(--border)]"}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-semibold">{r.name} <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-bold ${r.stopped ? "bg-red-600 text-white" : "bg-[var(--accent-soft)] text-[var(--accent-text)]"}`}>{r.stopped ? "Stopped" : "Running"}</span></div>
              <p className="text-sm text-[var(--text-2)]">{r.stopped ? r.off : r.on}</p>
              {r.changed && <p className="text-xs text-[var(--muted)]">Last changed {r.changed}</p>}
            </div>
            {asking === r.key ? (
              <div className="flex gap-2">
                <button type="button" className={r.stopped ? "btn-primary py-2" : "btn-secondary py-2 !border-red-500 !text-red-600"} disabled={pending} onClick={() => flip(r)}>{r.stopped ? `Yes, start ${r.name.toLowerCase()}` : `Yes, stop ${r.name.toLowerCase()}`}</button>
                <button type="button" className="btn-secondary py-2" onClick={() => setAsking(null)}>No</button>
              </div>
            ) : (
              <button type="button" className="btn-secondary py-2" disabled={pending || locked} onClick={() => setAsking(r.key)}>{r.stopped ? "Start again" : "Stop"}</button>
            )}
          </div>
        </div>
      ))}
      {note && <p role="status" className="text-sm font-medium text-[var(--text-2)]">{note}</p>}
      {err && <p role="alert" className="text-sm font-medium text-red-600">{err}</p>}
    </div>
  );
}
