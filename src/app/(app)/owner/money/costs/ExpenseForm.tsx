"use client";
import { useActionState, useEffect, useRef } from "react";
import { addExpense, deleteExpense, updateExpense } from "@/app/actions";
import { confirmSubmit } from "@/components/Ask";

type Expense = { id: number; name: string; amount: number; spent_on: string; category: string | null; note: string | null };

/** Add an expense, or edit one (with Delete) when `e` is given. */
export default function ExpenseForm({ e, categories, defaultDate, onDone }: { e?: Expense; categories: string[]; defaultDate: string; onDone?: () => void }) {
  const [state, act, pending] = useActionState(e ? updateExpense : addExpense, undefined);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && !e) form.current?.reset();
    if (state?.ok && e) onDone?.();
  }, [state, e, onDone]);
  return (
    <form ref={form} action={act} className="grid gap-2 sm:grid-cols-6">
      {e && <input type="hidden" name="id" value={e.id} />}
      <input name="name" required defaultValue={e?.name} placeholder="What was it? (e.g. Gas)" className="input sm:col-span-2" aria-label="Expense name" />
      <input name="amount" required inputMode="decimal" defaultValue={e?.amount} placeholder="$ Amount" className="input" aria-label="Amount" />
      <input name="spent_on" type="date" required defaultValue={e?.spent_on ?? defaultDate} className="input" aria-label="Date" />
      <select name="category" defaultValue={e?.category ?? "Other"} className="input sm:col-span-2" aria-label="Category">
        {categories.map((c) => <option key={c}>{c}</option>)}
      </select>
      <input name="note" defaultValue={e?.note ?? ""} placeholder="Note (optional)" className="input sm:col-span-4" aria-label="Note" />
      <div className="flex gap-2 sm:col-span-2">
        <button className="btn-primary flex-1" disabled={pending}>{pending ? "Saving…" : e ? "Save" : "+ Add expense"}</button>
        {e && <button type="button" className="btn-secondary" onClick={onDone}>Cancel</button>}
      </div>
      {state?.error && <p className="text-sm font-medium text-red-600 sm:col-span-6">{state.error}</p>}
      {state?.ok && !e && <p className="text-sm font-medium text-[var(--accent-text)] sm:col-span-6">{state.ok}</p>}
    </form>
  );
}

export function DeleteExpense({ id, name }: { id: number; name: string }) {
  return (
    <form action={deleteExpense} onSubmit={confirmSubmit(`Delete "${name}"?`, { yes: "Delete", danger: true })}>
      <input type="hidden" name="id" value={id} />
      <button className="text-xs font-semibold text-red-600 hover:underline">Delete</button>
    </form>
  );
}
