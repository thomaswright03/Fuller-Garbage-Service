"use client";
import { useState } from "react";
import ExpenseForm, { DeleteExpense } from "./ExpenseForm";

type Expense = { id: number; name: string; amount: number; spent_on: string; category: string | null; note: string | null; day: string };

/** One expense in the list; Edit opens the form in place. */
export default function ExpenseRow({ e, categories }: { e: Expense; categories: string[] }) {
  const [edit, setEdit] = useState(false);
  if (edit) return <li className="py-3"><ExpenseForm e={e} categories={categories} defaultDate={e.spent_on} onDone={() => setEdit(false)} /></li>;
  return (
    <li className="flex items-center gap-3 py-2.5 text-sm">
      <span className="w-14 shrink-0 text-xs text-[var(--muted)]">{e.day}</span>
      <span className="min-w-0 flex-1">
        <span className="font-semibold">{e.name}</span>
        {e.category && <span className="ml-2 rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">{e.category}</span>}
        {e.note && <span className="block truncate text-xs text-[var(--muted)]">{e.note}</span>}
      </span>
      <span className="num font-semibold">{(Number(e.amount) || 0).toLocaleString("en-US", { style: "currency", currency: "USD" })}</span>
      <button type="button" onClick={() => setEdit(true)} className="text-xs font-semibold text-[var(--accent-text)] hover:underline">Edit</button>
      <DeleteExpense id={e.id} name={e.name} />
    </li>
  );
}
