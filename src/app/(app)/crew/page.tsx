import { isOwnerView, requireCrew } from "@/lib/auth";
import ZonePicker from "@/components/ZonePicker";
import { db } from "@/lib/db";
import { runData } from "@/lib/crew";
import { prettyDate } from "@/lib/util";
import CrewRun from "@/components/CrewRun";
import CrewSwitcher from "@/components/CrewSwitcher";

export const metadata = { title: "Today's run" };

export default async function CrewToday({ searchParams }: { searchParams: Promise<{ run?: string; u?: string; zone?: string }> }) {
  const me = await requireCrew();
  const sp = await searchParams;
  const sql = await db();
  // An owner working the cans as themselves: zone picker instead of the crew switcher.
  if (me.role === "owner" && (await isOwnerView())) {
    const zones = await sql<{ id: number; name: string; color: string }[]>`select id, name, color from zones order by name`;
    const zone = zones.find((z) => String(z.id) === sp.zone)?.id ?? null;
    const data = await runData(me, sp.run, null, zone);
    return (
      <div className="space-y-4 max-w-2xl">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="muted">{prettyDate(data.date)}</p>
            <h1 className="h1 truncate">Let&apos;s roll, {me.name.split(" ")[0]}</h1>
          </div>
          <ZonePicker zones={zones} value={zone} />
        </div>
        <CrewRun key={`${data.run}-z${zone ?? "all"}`} data={data} meId={me.id} owner={false} payType="none" />
      </div>
    );
  }
  const owner = me.role === "owner";
  const crew = owner ? await sql<{ id: number; name: string }[]>`select id, name from users where active and role = 'employee' order by name` : [];
  const forUser = owner && sp.u ? Number(sp.u) || null : null;
  const data = await runData(me, sp.run, forUser);
  const first = me.name.split(" ")[0];
  return (
    <div className="space-y-4 max-w-2xl">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="muted">{prettyDate(data.date)}</p>
          <h1 className="h1 truncate">{owner ? "Can crew today" : `Let's roll, ${first}`}</h1>
        </div>
        {owner && crew.length > 0 && <CrewSwitcher crew={crew} value={forUser} />}
      </div>
      <CrewRun key={`${data.run}-${forUser ?? "all"}`} data={data} meId={me.id} owner={owner} payType={me.pay_type} />
    </div>
  );
}
