import Link from "next/link";
import { ownerSettings } from "@/lib/owner";
import { requireKnocking } from "@/lib/auth";
import { db } from "@/lib/db";
import { TZ, todayISO } from "@/lib/util";
import KnockForm from "./KnockForm";
import { knockStreets } from "@/lib/knockStreets";
import Icon from "@/components/Icon";

export const metadata = { title: "Knock" };

export default async function KnockPage() {
  const me = await requireKnocking();
  const sql = await db();
  const today = todayISO();
  const knocks = await sql`
    select l.id, l.lat, l.lng, l.address, l.status, l.client_id, l.name, l.notes,
      u.name as knocker, to_char(l.created_at at time zone ${TZ}, 'Mon FMDD, FMHH12:MI AM') as knocked_on,
      (l.client_id is null and (${me.role === "owner"} or l.knocked_by = ${me.id} or l.owner_id = ${me.id})) as can_edit,
      (${me.role === "owner"} or (l.knocked_by = ${me.id} and l.client_id is null and l.created_at > now() - interval '24 hours')) as can_delete,
      (${me.role !== "owner"} and l.knocked_by = ${me.id} and l.client_id is null and l.created_at <= now() - interval '24 hours') as delete_expired
    from leads l left join users u on u.id = l.knocked_by
    where l.lat is not null
    -- Do not knock pins always load, however old; then the newest of the rest.
    order by (l.status = 'no_knock') desc, l.created_at desc limit 3000`;
  // Knockers see their own turf outlined; owners see every turf.
  const zones = me.role === "owner"
    ? await sql`select id, name, color, polygon from turfs`
    : await sql`select t.id, t.name, t.color, t.polygon from turfs t join knocker_turfs k on k.turf_id = t.id where k.user_id = ${me.id}`;
  const [{ n: doorsToday }] = await sql<{ n: number }[]>`select count(*)::int as n from leads where knocked_by = ${me.id} and (created_at at time zone ${TZ})::date = ${today}`;
  // New sign-ups get the price in owner Settings.
  const lastPrice = { monthly_price: (await ownerSettings()).monthly_price };
  return (
    <div className="knock-full space-y-2">
      <Link href="/profile/stats" className="inline-flex w-fit items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] pl-2.5 pr-3 py-1 text-[13px] font-medium text-[var(--text-2)] shadow-sm hover:bg-[var(--surface-2)]">
        <Icon name="door" size={15} className="text-[var(--muted)]" />Doors knocked today
        <span className="rounded-full bg-[var(--accent-soft)] px-2 py-px text-[13px] font-semibold num text-[var(--accent-text)]">{doorsToday}</span>
      </Link>
      {zones.length === 0 && me.role === "knocker" && <p className="muted">You don&apos;t have turf yet. Ask an owner to give you a neighborhood.</p>}
      <KnockForm today={today} knocks={knocks as never} zones={zones as never} defaultPrice={lastPrice?.monthly_price} streets={await knockStreets()} />
    </div>
  );
}
