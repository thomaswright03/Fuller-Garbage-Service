import Link from "next/link";
import Icon from "@/components/Icon";
import { notFound, redirect } from "next/navigation";
import { requireKnocking } from "@/lib/auth";
import { db } from "@/lib/db";
import { isoDate, prettyDate, todayISO } from "@/lib/util";
import KnockForm from "../../knock/KnockForm";
import { deleteLead } from "../../../actions";

export const metadata = { title: "Door" };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireKnocking();
  const { id } = await params;
  const sql = await db();
  const [lead] = await sql`select l.*, u.name as knocker from leads l left join users u on u.id=l.knocked_by where l.id=${Number(id)}`;
  if (!lead || (me.role !== "owner" && lead.knocked_by !== me.id && lead.owner_id !== me.id)) notFound();
  // Once a house is a customer, only owners can change it; everyone else sees the customer page.
  if (lead.client_id && me.role !== "owner") redirect(`/clients/${lead.client_id}`);
  return (
    <div className="space-y-4">
      <Link href={me.role === "owner" ? "/leads" : "/knock"} className="back-link"><Icon name="arrowLeft" size={15} />{me.role === "owner" ? "Leads" : "Map"}</Link>
      <h1 className="h1">Edit lead</h1>
      <p className="muted">Knocked {prettyDate(lead.created_at)}{lead.knocker ? ` by ${lead.knocker}` : ""}</p>
      {lead.status === "client" && !lead.client_id && (
        <Link href={`/clients/new?lead=${lead.id}`} className="btn-primary w-full">Finish customer sign-up →</Link>
      )}
      <KnockForm
        today={todayISO()}
        lead={{ ...lead, follow_up_date: isoDate(lead.follow_up_date) } as never}
      />
      {me.role === "owner" && (
        <form action={deleteLead}>
          <input type="hidden" name="id" value={lead.id} />
          <button className="btn-danger w-full">Delete lead</button>
        </form>
      )}
    </div>
  );
}
