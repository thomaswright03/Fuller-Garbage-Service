import Link from "next/link";
import { ownerSettings } from "@/lib/owner";
import Icon from "@/components/Icon";
import { requireKnocking } from "@/lib/auth";
import { db } from "@/lib/db";
import { todayISO } from "@/lib/util";
import ClientForm from "@/components/ClientForm";

export const metadata = { title: "New customer" };

export default async function NewClient({ searchParams }: { searchParams: Promise<{ lead?: string }> }) {
  await requireKnocking();
  const { lead } = await searchParams;
  const sql = await db();
  const [l] = lead ? await sql`select * from leads where id=${Number(lead)}` : [];
  const p = { price: (await ownerSettings()).monthly_price };
  return (
    <div className="space-y-4">
      <Link href={l ? "/knock" : "/clients"} className="back-link"><Icon name="arrowLeft" size={15} />Back</Link>
      <h1 className="h1">New customer</h1>
      <ClientForm
        today={todayISO()}
        defaultPrice={p?.price ?? undefined}
        client={l ? { lead_id: l.id, name: l.name, address: l.address, lat: l.lat, lng: l.lng, phone: l.phone, email: l.email, notes: l.notes } : {}}
      />
    </div>
  );
}
