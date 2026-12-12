import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { stopsFor } from "@/lib/stops";
import { addDays, prettyDate, todayISO, weekdayOf } from "@/lib/util";
import RouteView from "@/components/RouteView";

export default async function RoutePage({ searchParams }: { searchParams: Promise<{ date?: string; kind?: string; zone?: string }> }) {
  const me = await requireUser();
  const sp = await searchParams;
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : todayISO();
  const kind = sp.kind === "in" ? "in" : "out";
  const sql = await db();
  const zones = me.role === "owner" ? await sql<{ id: number; name: string }[]>`select id, name from zones order by name` : [];
  const zoneId = sp.zone ? Number(sp.zone) : null;
  const stops = await stopsFor(date, kind, me, zoneId);
  const workers = me.role === "owner" ? await sql<{ id: number; name: string }[]>`select id, name from users where active order by role desc, name` : [];
  return (
    <div className="space-y-3">
      <h1 className="h1">Route</h1>
      <p className="muted">
        {prettyDate(date)} • {kind === "out" ? `cans to the curb for ${weekdayOf(addDays(date, 1))} pickup` : `bring cans back after ${weekdayOf(date)} pickup`}
      </p>
      {zones.length > 0 && (
        <form className="flex gap-2">
          <input type="hidden" name="date" value={date} />
          <input type="hidden" name="kind" value={kind} />
          <select name="zone" defaultValue={sp.zone || ""} className="input">
            <option value="">All zones</option>
            {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
          <button className="btn-secondary">Go</button>
        </form>
      )}
      <RouteView key={`${date}-${kind}-${zoneId}`} stops={stops} date={date} kind={kind} owner={me.role === "owner"} workers={workers} meId={me.id} />
    </div>
  );
}
