import Link from "next/link";
import Icon from "@/components/Icon";
import { isOwnerSide, requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import EmployeeForm from "@/components/EmployeeForm";

export const metadata = { title: "Add employee" };

export default async function NewEmployee() {
  await requireOwner();
  const sql = await db();
  const zones = await sql<{ id: number; name: string; color: string; flat_rate: number }[]>`select id, name, color, flat_rate from zones order by name`;
  return (
    <div className="space-y-4">
      <Link href={(await isOwnerSide()) ? "/owner/people" : "/team"} className="back-link"><Icon name="arrowLeft" size={15} />{(await isOwnerSide()) ? "People" : "Team"}</Link>
      <h1 className="h1">Add a person</h1>
      <p className="muted">Pick their role (door knocker, can crew or owner), a username and a temporary password. They can change the password after signing in.</p>
      <EmployeeForm emp={{}} zones={zones.map((z) => ({ ...z, assigned: false, override: null }))} />
    </div>
  );
}
