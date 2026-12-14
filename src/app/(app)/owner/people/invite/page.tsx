import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { colorName } from "@/lib/util";
import Icon from "@/components/Icon";
import InviteForm from "@/components/InviteForm";

export const metadata = { title: "Sign-up links" };
export const dynamic = "force-dynamic";

/** New employee: fill in what you know, then make a sign-up link to text them. */
export default async function NewEmployeeInvite() {
  await requireOwner();
  const sql = await db();
  const zones = await sql<{ id: number; name: string; color: string }[]>`select id, name, color from zones order by pickup_day nulls last, name`;
  const turfs = await sql<{ id: number; name: string; color: string }[]>`select id, name, color from turfs order by name`;
  const [rp] = await sql<{ value: string }[]>`select value from settings where key = 'zone_run_pay'`;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/owner/people" className="back-link"><Icon name="arrowLeft" size={15} />Employees</Link>
      <div><h1 className="h1">New employee</h1><p className="muted">Set their job and pay, then tap Create link. Text them the link; they fill in the rest (contact, how to pay them, username and password) and they&apos;re signed up.</p></div>
      <InviteForm zones={zones.map((z) => ({ ...z, name: `(${colorName(z.color)}) ${z.name}` }))} turfs={turfs} runPay={rp && rp.value !== "" ? Number(rp.value) : 20} />
      <p className="text-center text-xs text-[var(--muted)]">Rather set them up yourself? <Link href="/owner/people/new" className="underline">Add with a username and password</Link>.</p>
    </div>
  );
}
