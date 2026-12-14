"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markPaid } from "@/app/actions";
import { money } from "@/lib/util";
import Icon from "./Icon";
import { pushUndo } from "./UndoToasts";

/** Payouts card: amount + Mark paid, with a 10-second Undo bar afterwards. */
export default function MarkPaidForm({ userId, name, kind, pay, owed }: { userId: number; name: string; kind: string; pay: string; owed: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  return (
    // A form action (not onSubmit) so a tap before the page finishes loading is replayed, not lost.
    <form className="space-y-1" action={(fd) => {
      start(async () => {
        const r = await markPaid(fd);
        setErr(r.error || "");
        if (r.id) pushUndo(r.id, `Paid ${name} ${money(Number(fd.get("amount")))}`);
        router.refresh();
      });
    }}>
      <div className="flex gap-2">
        <input type="hidden" name="user_id" value={userId} />
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="p" value={pay} />
        <input name="amount" inputMode="decimal" aria-label="Amount paid" className="input py-2" defaultValue={owed.toFixed(2)} required />
        <button className="btn-primary shrink-0 py-2" disabled={pending}><Icon name="check" size={16} />{pending ? "Saving…" : "Mark paid"}</button>
      </div>
      {err && <p className="text-xs font-medium text-red-600">{err}</p>}
    </form>
  );
}
