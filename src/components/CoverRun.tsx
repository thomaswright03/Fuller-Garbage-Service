"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { coverRun } from "@/app/actions";

/** Status page: hand the unfinished stops of one run to another crew member for the day (or give them back). */
export default function CoverRun({ zoneId, date, kind, crew, coveredBy }: { zoneId: number | null; date: string; kind: "out" | "in"; crew: { id: number; name: string }[]; coveredBy: number | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  if (!crew.length) return null;
  return (
    <span className="flex flex-col gap-0.5">
      <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
        {coveredBy ? "Covered by" : "Have someone cover it"}
        <select aria-label="Who covers this run" disabled={pending} value={coveredBy || ""} className="input w-auto py-1 text-xs"
          onChange={(e) => { const v = e.target.value ? Number(e.target.value) : null; start(async () => { setErr(null); const r = await coverRun(zoneId, date, kind, v); if (r.error) setErr(r.error); else router.refresh(); }); }}>
          <option value="">{coveredBy ? "Give back to the zone's crew" : "Pick a person…"}</option>
          {crew.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {pending && <span>Saving…</span>}
      </label>
      {err && <span className="text-xs text-red-600">{err}</span>}
    </span>
  );
}
