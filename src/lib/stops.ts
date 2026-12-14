import "server-only";
import { db } from "./db";
import type { User } from "./auth";
import { addDays, startOfWeek, weekdayOf } from "./util";
import { cityPickupDay } from "./holidays";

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
  garbage: boolean;
  recycling: boolean;
  /** Name of whoever marked it done (null when not done, or skipped). */
  done_by: string | null;
  status: "todo" | "done" | "skipped";
  skip_reason: string | null;
  note: string | null;
  has_photo: boolean;
  done_at: string | null;
  worker: string | null;
  worker_id: number | null;
  /** Set when an owner moved this stop to a specific person for the day. */
  assigned_to: number | null;
  assigned_name: string | null;
  /** Cache-busting version of the cans photo (served at /crew/photo/:id), or null when there's none. */
  photo_v: number | null;
  /** Owner-set walking order for the stop's zone (lower first), or null. */
  route_pos: number | null;
  /** Customer started in the last 7 days. */
  is_new: boolean;
};

/**
 * Whose customers are picked up on this date. Follows the City of Phoenix holiday rules automatically
 * (see holidays.ts), and the owner's manual "pickup is a day late this week" switch on top.
 */
export async function scheduledDay(pickupDate: string): Promise<{ day: string; shifted: boolean; holiday: string | null }> {
  const sql = await db();
  const [h] = await sql`select 1 from holiday_shifts where week_start = ${startOfWeek(pickupDate)}`;
  if (h) return { day: weekdayOf(addDays(pickupDate, -1)), shifted: true, holiday: "Owner set a late week" };
  const c = cityPickupDay(pickupDate);
  return { day: c.day ?? "None", shifted: !!c.holiday, holiday: c.holiday ? `${c.holiday.name} week` : null };
}

/** forUserId: an owner looking at one crew member's run. */
export type StopOpts = { forUserId?: number | null };

/**
 * Stops for a date. kind "out": cans go to the curb on `date` because pickup is the next day.
 * kind "in": pickup is on `date`, so cans come back up.
 * Crew see stops in their zones, plus any an owner moved to them for that day, minus any moved away.
 * Owners see everything, or one crew member's run with opts.forUserId.
 */
/** Unpaid customers come off routes from this month on (the rule was agreed mid-December 2026). */
export const UNPAID_RULE_FROM = "2027-01-01";

/** True when, on this pickup date, customers who haven't paid the month's bill are left off routes. */
export async function unpaidCut(pickupDate: string): Promise<boolean> {
  if (pickupDate < UNPAID_RULE_FROM) return false;
  const sql = await db();
  const [r] = await sql<{ value: string }[]>`select value from settings where key = 'unpaid_off_day'`;
  const day = r && Number(r.value) >= 1 ? Number(r.value) : 5;
  return Number(pickupDate.slice(8, 10)) >= day;
}

export async function stopsFor(date: string, kind: "out" | "in", user: User, zoneId?: number | null, opts: StopOpts = {}): Promise<Stop[]> {
  const sql = await db();
  const pickupDate = kind === "out" ? addDays(date, 1) : date;
  const { day: pickupDay } = await scheduledDay(pickupDate);
  const who = user.role === "owner" ? opts.forUserId ?? null : user.id;
  const cut = await unpaidCut(pickupDate);
  const rows = await sql<Stop[]>`
    select c.id, c.name, c.address, c.lat, c.lng, c.cans, c.access_notes, c.phone, c.zone_id,
      z.name as zone_name, z.color as zone_color,
      concat_ws(' + ', case when coalesce(z.pickup_day, c.garbage_day) = ${pickupDay} then 'trash' end, case when c.recycling_day = ${pickupDay} then 'recycling' end) as why,
      (coalesce(z.pickup_day, c.garbage_day) = ${pickupDay}) as garbage, (c.recycling_day = ${pickupDay}) as recycling,
      case when s.status = 'done' then u.name end as done_by,
      coalesce(s.status, 'todo') as status, s.skip_reason, s.note, (s.photo is not null) as has_photo,
      s.created_at as done_at, u.name as worker, s.user_id as worker_id,
      a.user_id as assigned_to, au.name as assigned_name,
      case when c.cans_photo is not null then coalesce(extract(epoch from c.cans_photo_at)::bigint, 1) end as photo_v,
      rp.position as route_pos,
      (coalesce(c.start_date, (c.created_at at time zone 'UTC')::date) > ${pickupDate}::date - 7) as is_new
    from clients c
    left join zones z on z.id = c.zone_id
    left join services s on s.client_id = c.id and s.service_date = ${date} and s.kind = ${kind}
    left join users u on u.id = s.user_id
    left join stop_assignments a on a.client_id = c.id and a.service_date = ${date} and a.kind = ${kind}
    left join users au on au.id = a.user_id
    left join route_positions rp on rp.client_id = c.id
    where c.status = 'active'
      -- A house in a zone goes out on the zone's run day (the owner can put a house in a zone with another day).
      and (coalesce(z.pickup_day, c.garbage_day) = ${pickupDay} or c.recycling_day = ${pickupDay})
      and (c.start_date is null or c.start_date <= ${pickupDate})
      and not exists (select 1 from customer_holds h where h.client_id = c.id and ${pickupDate}::date between h.start_date and h.end_date)
      and (${zoneId ?? null}::int is null or c.zone_id = ${zoneId ?? null}::int)
      -- Past the grace day, customers who haven't paid this month's bill are off the route (their sign-up month is free of this).
      and not (${cut}::boolean and coalesce(c.start_date, c.created_at::date) < date_trunc('month', ${pickupDate}::date)
        -- A card on autopay is charged on the customer's own day of the month, so it counts as paid.
        and c.stripe_subscription_id is null
        and not exists (select 1 from payments p where p.client_id = c.id and p.for_month = to_char(${pickupDate}::date, 'YYYY-MM')))
      and (${who}::int is null
        or a.user_id = ${who}::int
        or (a.user_id is null and c.zone_id in (select zone_id from employee_zones where user_id = ${who}::int)))
    order by c.name`;
  return rows.map((r) => ({ ...r, photo_v: r.photo_v == null ? null : Number(r.photo_v), done_at: r.done_at ? new Date(r.done_at).toISOString() : null }));
}
