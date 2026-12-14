"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { asPayday, periodPay, shortDay } from "@/lib/payouts";
import { PIN_NEEDED, editUnlocked, ownerControlsOpen } from "@/lib/pin";
import { requireOwner } from "@/lib/auth";
import { binRow, eraseBinItem, restoreBinItem } from "@/lib/bin";
import { money, todayISO } from "@/lib/util";
import { n, s, type FormState } from "./shared";

/* Money: customer payments, payouts, costs, and the Deleted list. */

/** Deleted list in Settings: put a payment, payout or cost back. Needs the owner PIN. */
export async function restoreDeleted(f: FormData): Promise<void> {
  const me = await requireOwner();
  if (!(await ownerControlsOpen(me.id))) return;
  const r = await restoreBinItem(n(f, "id") ?? 0);
  revalidatePath("/", "layout");
  if (r.error) redirect("/owner/settings?bin=stuck#deleted");
}

/** Deleted list in Settings: erase one for good. Needs the owner PIN. */
export async function eraseDeleted(f: FormData): Promise<void> {
  const me = await requireOwner();
  if (!(await ownerControlsOpen(me.id))) return;
  await eraseBinItem(n(f, "id") ?? 0);
  revalidatePath("/", "layout");
}

export async function recordPayment(f: FormData) {
  await requireOwner();
  const sql = await db();
  const amount = n(f, "amount");
  if (!amount) return;
  const on = s(f, "paid_on") ?? todayISO();
  // Which month's bill this pays. Left out, it's the month it was paid in.
  const month = /^\d{4}-\d{2}$/.test(s(f, "for_month") ?? "") ? s(f, "for_month")! : on.slice(0, 7);
  // A double tap on the button must not record the same payment twice.
  const [again] = await sql`select 1 from payments where client_id = ${n(f, "client_id")} and amount = ${amount} and for_month = ${month} and stripe_ref is null and created_at > now() - interval '15 seconds'`;
  if (again) return;
  await sql`insert into payments (client_id, amount, paid_on, method, note, for_month) values (${n(f, "client_id")}, ${amount}, ${on}, ${s(f, "method")}, ${s(f, "note")}, ${month})`;
  revalidatePath("/", "layout");
}

export async function deletePayment(f: FormData) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const sql = await db();
  const id = n(f, "id") ?? 0;
  const [p] = await sql<{ amount: number; paid_on: string; name: string | null }[]>`select p.amount, p.paid_on::text, c.name from payments p left join clients c on c.id = p.client_id where p.id = ${id}`;
  if (p) await binRow("payments", id, `${money(p.amount)} from ${p.name ?? "a customer"}, ${p.paid_on}`, me.name);
  revalidatePath("/", "layout");
}

export async function addPayout(f: FormData) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const sql = await db();
  const amount = n(f, "amount");
  if (!amount) return;
  const kind = s(f, "kind") === "royalty" ? "royalty" : "pay";
  await sql`insert into payouts (user_id, amount, paid_on, note, kind) values (${n(f, "user_id")}, ${amount}, ${s(f, "paid_on") ?? todayISO()}, ${s(f, "note")}, ${kind})`;
  revalidatePath("/", "layout");
}

/** Payouts "Mark paid": records the payment right away and returns its id so it can be undone for 10 seconds. */
export async function markPaid(f: FormData): Promise<{ id?: number; error?: string }> {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return { error: PIN_NEEDED };
  const sql = await db();
  const amount = n(f, "amount");
  if (!amount || amount <= 0) return {};
  const kind = s(f, "kind") === "royalty" ? "royalty" : "pay";
  const userId = n(f, "user_id");
  const pay = asPayday(s(f, "p"));
  if (!pay || !userId) return { error: "Pick a pay period." };
  // What they earned is worked out here, not sent by the page, and kept with the payment so the period stays as it was.
  const r = await periodPay(pay);
  if (r.inProgress) return { error: "That pay period hasn't ended yet." };
  const line = kind === "pay" ? r.crew.find((c) => c.u.id === userId) : r.kn.find((c) => c.k.id === userId);
  if (!line) return { error: "They have nothing to be paid for in that period." };
  const note = `${shortDay(r.per.from)} – ${shortDay(r.per.to)} ${kind === "pay" ? "pay" : "door knocking"} ${r.per.tag}`;
  const [row] = await sql<{ id: number }[]>`insert into payouts (user_id, amount, paid_on, note, kind, period_from, earned)
    values (${userId}, ${amount}, ${todayISO()}, ${note}, ${kind}, ${r.per.from}, ${line.earned}) returning id`;
  revalidatePath("/", "layout");
  return { id: row.id };
}

/** Take back a payment recorded by mistake (Payouts, "Payments made"). */
export async function removePayout(f: FormData) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const sql = await db();
  const id = n(f, "id") ?? 0;
  const [p] = await sql<{ amount: number; paid_on: string; name: string | null }[]>`select p.amount, p.paid_on::text, u.name from payouts p left join users u on u.id = p.user_id where p.id = ${id}`;
  if (p) await binRow("payouts", id, `${money(p.amount)} paid to ${p.name ?? "someone"}, ${p.paid_on}`, me.name);
  revalidatePath("/", "layout");
}

/** Undo a just-made payment (the Undo button after Mark paid). */
export async function undoPayout(id: number) {
  const me = await requireOwner();
  if (!(await editUnlocked(me.id))) return;
  const sql = await db();
  await sql`delete from payouts where id = ${id} and created_at > now() - interval '2 minutes'`;
  revalidatePath("/", "layout");
}

function expenseFields(f: FormData) {
  const name = s(f, "name"), amount = n(f, "amount"), spent_on = s(f, "spent_on");
  if (!name) return { error: "Give the expense a name." } as const;
  if (amount == null || amount <= 0) return { error: "Enter an amount above $0." } as const;
  if (spent_on && !/^\d{4}-\d{2}-\d{2}$/.test(spent_on)) return { error: "Pick a date." } as const;
  return { row: { name, amount, spent_on: spent_on ?? todayISO(), category: s(f, "category"), note: s(f, "note") } } as const;
}

export async function addExpense(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireOwner();
  const v = expenseFields(f);
  if ("error" in v) return { error: v.error };
  const sql = await db();
  await sql`insert into expenses ${sql({ ...v.row, created_by: me.id })}`;
  revalidatePath("/owner/money", "layout");
  return { ok: `Added ${v.row.name}.` };
}

export async function updateExpense(_: FormState, f: FormData): Promise<FormState> {
  await requireOwner();
  const v = expenseFields(f);
  if ("error" in v) return { error: v.error };
  const sql = await db();
  await sql`update expenses set ${sql(v.row)} where id = ${n(f, "id")}`;
  revalidatePath("/owner/money", "layout");
  return { ok: "Saved." };
}

export async function deleteExpense(f: FormData) {
  const me = await requireOwner();
  const sql = await db();
  const id = n(f, "id") ?? 0;
  const [x] = await sql<{ amount: number; spent_on: string; label: string | null }[]>`select amount, spent_on::text, name as label from expenses where id = ${id}`;
  if (x) await binRow("expenses", id, `${money(x.amount)} cost${x.label ? `, ${x.label}` : ""}, ${x.spent_on}`, me.name);
  revalidatePath("/owner/money", "layout");
}
