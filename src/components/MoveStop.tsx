"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { assignStop, undoStop } from "@/app/actions";

/** Owner: move one stop to a crew member for today. A skipped stop goes back on the list for them. */
export default function MoveStop({ clientId, date, kind, people, value, reopen }: { clientId: number; date: string; kind: "out" | "in"; people: { id: number; name: string }[]; value: number | null; reopen?: boolean }) {
  const router = useRouter();
  const [v, setV] = useState<string>(value ? String(value) : "");
  const [pending, start] = useTransition();
  return (
    <select
      aria-label="Move this stop to"
      disabled={pending}
      className="input w-auto max-w-[9.5rem] py-1.5 text-xs"
      value={v}
      onChange={(e) => {
        const next = e.target.value;
        setV(next);
        start(async () => {
          await assignStop(clientId, date, kind, next ? Number(next) : null);
          if (reopen && next) await undoStop(clientId, date, kind);
          router.refresh();
        });
      }}
    >
      <option value="">{value ? "Back to zone" : "Move to…"}</option>
      {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}
