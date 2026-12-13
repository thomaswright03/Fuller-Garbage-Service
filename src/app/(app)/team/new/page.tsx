import Link from "next/link";
import Icon from "@/components/Icon";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import EmployeeForm from "@/components/EmployeeForm";

export default async function NewEmployee() {
  await requireOwner();
  const sql = await db();
  const zones = await sql<{ id: number; name: string; color: string; flat_rate: number }[]>`select id, name, color, flat_rate from zones order by name`;
  return (
    <div className="space-y-4">
      <Link href="/team" className="back-link"><Icon name="arrowLeft" size={15} />Team</Link>
      <h1 className="h1">Add employee</h1>
      <EmployeeForm emp={{}} zones={zones.map((z) => ({ ...z, assigned: false, override: null }))} />
    </div>
  );
}
