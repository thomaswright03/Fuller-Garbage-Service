import "server-only";
import { db } from "./db";
import { todayISO } from "./util";

export const EXPENSE_CATEGORIES = ["Gas", "Bags", "Flyers", "Truck", "Equipment", "Dump fees", "Other"];

/** A month from ?m=YYYY-MM (this month if missing): first and last day, label, and the months on each side. */
export function monthOf(m?: string) {
  const month = /^\d{4}-\d{2}$/.test(m || "") ? m! : todayISO().slice(0, 7);
  const [y, mo] = month.split("-").map(Number);
  return {
    month, y, mo,
    from: `${month}-01`,
    to: new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10),
    label: new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }),
    short: new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
    prev: new Date(Date.UTC(y, mo - 2, 15)).toISOString().slice(0, 7),
    next: new Date(Date.UTC(y, mo, 15)).toISOString().slice(0, 7),
  };
}

/** The 6 months ending with this one. */
export function lastSix(y: number, mo: number) {
  return Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(y, mo - 6 + i, 15)).toISOString().slice(0, 7));
}

/** Customers counted as paying in a month (started by its last day, not ended before its first, not paused). */
export async function activeCount(from: string, to: string) {
  const sql = await db();
  const [r] = await sql<{ n: number }[]>`select count(*)::int as n from clients
    where coalesce(start_date, created_at::date) <= ${to} and (ended_on is null or ended_on >= ${from}) and status <> 'paused'`;
  return r.n;
}

/** Everything that went out in a month: crew pay, door knocker royalties, owner pay, and expenses you entered. */
export async function costsFor(from: string, to: string) {
  const sql = await db();
  const [r] = await sql<{ crew: number; royalties: number; owners: number; expenses: number }[]>`select
    (select coalesce(sum(p.amount),0)::float from payouts p left join users u on u.id = p.user_id where p.paid_on between ${from} and ${to} and p.kind <> 'royalty' and u.role is distinct from 'owner') as crew,
    (select coalesce(sum(p.amount),0)::float from payouts p left join users u on u.id = p.user_id where p.paid_on between ${from} and ${to} and p.kind = 'royalty' and u.role is distinct from 'owner') as royalties,
    (select coalesce(sum(p.amount),0)::float from payouts p join users u on u.id = p.user_id where p.paid_on between ${from} and ${to} and u.role = 'owner') as owners,
    (select coalesce(sum(amount),0)::float from expenses where spent_on between ${from} and ${to}) as expenses`;
  return { ...r, total: r.crew + r.royalties + r.owners + r.expenses };
}
