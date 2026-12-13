"use client";
import { useActionState } from "react";
import { savePitch } from "@/app/actions";

export default function PitchEditor({ text }: { text: string }) {
  const [state, action, pending] = useActionState(savePitch, undefined);
  return (
    <form action={action} className="card space-y-2">
      <h2 className="h2">Edit the pitch sheet</h2>
      <p className="muted">Lines in ALL CAPS show as headings. Knockers see it right away.</p>
      <textarea name="pitch" defaultValue={text} rows={16} className="input font-mono text-sm" />
      {state?.ok && <p className="text-green-700 text-sm">{state.ok}</p>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
    </form>
  );
}
