import "server-only";
import { db } from "./db";
import type { User } from "./auth";
import { addDays, weekdayOf } from "./util";

export type Stop = {
  id: number;
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  cans: number;
  access_notes: string | null;
  phone: string | null;
  zone_id: number | null;
  zone_name: string | null;
  zone_color: string | null;
  why: string;
  done_by: string | null;
};

/**
 * Stops for a date. kind "out": cans go to the curb on `date` because pickup is the next day.
 * kind "in": pickup is on `date`, so cans come back up.
 */
export async function stopsFor(date: string, kind: "out" | "in", user: User, zoneId?: number | null): Promise<Stop[]> {
  const sql = await db();
  const pickupDay = kind === "out" ? weekdayOf(addDays(date, 1)) : weekdayOf(date);
  const onlyMine = user.role !== "owner";
  const rows = await sql<Stop[]>`
    select c.id, c.name, c.address, c.lat, c.lng, c.cans, c.access_notes, c.phone, c.zone_id,
      z.name as zone_name, z.color as zone_color,
      concat_ws(' + ', case when c.garbage_day = ${pickupDay} then 'trash' end, case when c.recycling_day = ${pickupDay} then 'recycling' end) as why,
      u.name as done_by
    from clients c
    left join zones z on z.id = c.zone_id
    left join services s on s.client_id = c.id and s.service_date = ${date} and s.kind = ${kind}
    left join users u on u.id = s.user_id
    where c.status = 'active'
      and (c.garbage_day = ${pickupDay} or c.recycling_day = ${pickupDay})
      and (c.start_date is null or c.start_date <= ${kind === "out" ? addDays(date, 1) : date})
      and (${zoneId ?? null}::int is null or c.zone_id = ${zoneId ?? null}::int)
      and (${!onlyMine} or c.zone_id in (select zone_id from employee_zones where user_id = ${user.id}))
    order by c.name`;
  return rows;
}
