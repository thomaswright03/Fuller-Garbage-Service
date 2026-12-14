"use client";
import { eraseDeleted } from "@/app/actions";
import { confirmSubmit } from "@/components/Ask";

/** Erase one deleted payment, payout or cost for good, after an in-app "are you sure". */
export default function EraseDeleted({ id, label }: { id: number; label: string }) {
  return (
    <form action={eraseDeleted} onSubmit={confirmSubmit(`Erase this for good? ${label}. It can't be brought back.`, { yes: "Erase for good", danger: true })}>
      <input type="hidden" name="id" value={id} />
      <button className="rounded-lg px-2.5 py-1.5 text-sm font-semibold text-red-600 hover:bg-red-500/10">Erase</button>
    </form>
  );
}
