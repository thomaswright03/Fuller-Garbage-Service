import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { PAY_TYPE_LABEL, payroll } from "@/lib/pay";
import { money, startOfWeek, todayISO } from "@/lib/util";

export const metadata = { title: "Team" };

export default async function TeamPage() {
  await requireOwner();
  const sql = await db();
  const users = await sql<{ id: number; name: string; username: string; role: string; active: boolean; pay_type: string; hourly_rate: number; per_can_rate: number; zones: string | null }[]>`
    select u.id, u.name, u.username, u.role, u.active, u.pay_type, u.hourly_rate, u.per_can_rate,
      (select string_agg(z.name, ', ' order by z.name) from employee_zones ez join zones z on z.id = ez.zone_id where ez.user_id = u.id) as zones
    from users u order by u.active desc, u.role desc, u.name`;
  const today = todayISO();
  const week = await payroll(startOfWeek(today), today);
  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h1 className="h1">Team</h1>
        <Link href="/team/new" className="btn-primary py-2">+ Add</Link>
      </div>
      <ul className="space-y-2">
        {users.map((u) => {
          const w = week.find((x) => x.user_id === u.id);
          const rate = u.pay_type === "hourly" ? `${money(u.hourly_rate)}/hr` : u.pay_type === "per_can" ? `${money(u.per_can_rate)}/house` : u.pay_type === "flat_zone" ? "per zone" : u.pay_type === "per_zone" ? "per zone run" : "";
          return (
            <li key={u.id}>
              <Link href={`/team/${u.id}`} className={`card flex justify-between gap-2 ${u.active ? "" : "opacity-50"}`}>
                <div className="min-w-0">
                  <div className="font-semibold">{u.name} {u.role === "owner" && <span className="pill bg-gray-900 text-white ml-1">owner</span>}{u.role === "knocker" && <span className="pill bg-amber-100 text-amber-800 ml-1">knocker</span>}{!u.active && <span className="pill bg-gray-200 ml-1">inactive</span>}</div>
                  <div className="muted">@{u.username} • {PAY_TYPE_LABEL[u.pay_type]} {rate}</div>
                  <div className="muted truncate">Zones: {u.zones || "none"}</div>
                </div>
                {w && u.pay_type !== "none" && (
                  <div className="text-right shrink-0">
                    <div className="font-bold text-green-700">{money(w.earned)}</div>
                    <div className="muted">this week</div>
                  </div>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
