"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { markPaid } from "@/app/actions";
import { money } from "@/lib/util";
import Icon from "./Icon";
import { pushUndo } from "./UndoToasts";

/** Payouts card: amount + Mark paid, with a 10-second Undo bar afterwards. */
export default function MarkPaidForm({ userId, name, kind, note, paidOn, owed }: { userId: number; name: string; kind: string; note: string; paidOn: string; owed: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    // A form action (not onSubmit) so a tap before the page finishes loading is replayed, not lost.
    <form className="flex gap-2" action={(fd) => {
      start(async () => {
        const r = await markPaid(fd);
        if (r.id) pushUndo(r.id, `Paid ${name} ${money(Number(fd.get("amount")))}`);
        router.refresh();
      });
    }}>
      <input type="hidden" name="user_id" value={userId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="note" value={note} />
      <input type="hidden" name="paid_on" value={paidOn} />
      <input name="amount" inputMode="decimal" aria-label="Amount paid" className="input py-2" defaultValue={owed.toFixed(2)} required />
      <button className="btn-primary shrink-0 py-2" disabled={pending}><Icon name="check" size={16} />{pending ? "Saving…" : "Mark paid"}</button>
    </form>
  );
}
