import "server-only";
import { db } from "./db";
import { TZ, addDays, startOfMonth, startOfWeek, todayISO } from "./util";

/** A come-back house goes back to the shared pool this many days after its follow-up date. */
export const RELEASE_DAYS = 3;

export type KnockStats = { doors: number; answered: number; signups: number; closeRate: number | null };

function shape(r: { doors: number; answered: number; signups: number }): KnockStats {
  return { ...r, closeRate: r.answered ? Math.round((r.signups / r.answered) * 100) : null };
}

/** Doors, people who answered, signups and close rate for one knocker (or everyone) since a date. */
export async function knockStats(userId: number | null, from: string): Promise<KnockStats> {
  const sql = await db();
  const [r] = await sql<{ doors: number; answered: number; signups: number }[]>`
    select count(*)::int as doors,
      count(*) filter (where status not in ('not_home', 'no_knock'))::int as answered,
      count(*) filter (where status = 'client')::int as signups
    from leads
    where (created_at at time zone ${TZ})::date >= ${from}
      and (${userId}::int is null or knocked_by = ${userId}::int)`;
  return shape(r);
}

export async function statsPeriods(userId: number | null) {
  const today = todayISO();
  const [day, week, month, all] = await Promise.all([
    knockStats(userId, today),
    knockStats(userId, startOfWeek(today)),
    knockStats(userId, startOfMonth(today)),
    knockStats(userId, "2000-01-01"),
  ]);
  return { day, week, month, all };
}

/** Doors and signups per day for the last `days` days. */
export async function dailyKnocks(userId: number | null, days = 14) {
  const sql = await db();
  const today = todayISO();
  const from = addDays(today, -(days - 1));
  const rows = await sql<{ d: string; doors: number; signups: number }[]>`
    select g.d::date::text as d,
      count(l.id)::int as doors,
      count(l.id) filter (where l.status = 'client')::int as signups
    from generate_series(${from}::date, ${today}::date, interval '1 day') g(d)
    left join leads l on (l.created_at at time zone ${TZ})::date = g.d::date
      and (${userId}::int is null or l.knocked_by = ${userId}::int)
    group by g.d order by g.d`;
  return rows;
}

/** Knockers ranked by signups, then doors, since a date. Everyone who knocked or is a knocker. */
export async function leaderboard(from: string) {
  const sql = await db();
  return sql<{ id: number; name: string; doors: number; signups: number }[]>`
    select u.id, u.name,
      count(l.id)::int as doors,
      count(l.id) filter (where l.status = 'client')::int as signups
    from users u
    left join leads l on l.knocked_by = u.id and (l.created_at at time zone ${TZ})::date >= ${from}
    where u.active
    group by u.id, u.name
    having count(l.id) > 0 or bool_or(u.role = 'knocker')
    order by signups desc, doors desc, u.name`;
}

/** Calendar months a customer was active, from their start month through their end (or this) month. */
export function monthsActive(start: string | null, ended: string | null, today = todayISO()): number {
  if (!start) return 0;
  const end = ended && ended < today ? ended : today;
  if (end < start) return 0;
  const [sy, sm] = start.slice(0, 7).split("-").map(Number);
  const [ey, em] = end.slice(0, 7).split("-").map(Number);
  return (ey - sy) * 12 + (em - sm) + 1;
}

export type RoyaltyClient = { id: number; name: string; address: string; status: string; start_date: string | null; ended_on: string | null; months: number; earned: number };

/** One person's royalties: every customer they signed, months active, and what's earned, paid and owed. */
export async function royaltiesFor(userId: number, rate: number) {
  const sql = await db();
  const clients = await sql<Omit<RoyaltyClient, "months" | "earned">[]>`
    select id, name, address, status, start_date::text, ended_on::text from clients
    where signed_by = ${userId} order by start_date desc nulls last, id desc`;
  const today = todayISO();
  const rows: RoyaltyClient[] = clients.map((c) => {
    const months = monthsActive(c.start_date, c.status === "cancelled" ? c.ended_on || today : null, today);
    return { ...c, months, earned: months * rate };
  });
  const [p] = await sql<{ paid: number }[]>`select coalesce(sum(amount), 0)::float as paid from payouts where user_id = ${userId} and kind = 'royalty'`;
  const earned = rows.reduce((a, r) => a + r.earned, 0);
  const active = rows.filter((r) => r.status === "active").length;
  return { clients: rows, earned, paid: p.paid, owed: earned - p.paid, active, monthly: active * rate };
}

export const DEFAULT_PITCH = `HI, I'M ___ WITH FULLER GARBAGE SERVICE
"Hi! I'm ___, I live right around here. We take your trash cans to the curb the night before pickup and bring them back up after, every week, so you never have to think about it."

THE PRICE
$25 a month, garbage and recycling. No contract. Cancel anytime.

CLOSE
"Want me to put you down to start this week? I just need your name, phone, and which day is garbage day."

COMMON PUSHBACK
• "We already do it ourselves." → "Totally. Most of our customers did too. It's for the weeks you forget, get home late, or it's 110 out."
• "Is it safe to leave my gate open?" → "We only need the side gate. Tell us the code or where you keep the cans and we'll close it every time."
• "Let me think about it." → "No problem. Can I come back Thursday? What time are you usually home?" (Log it as Come back.)
• "Too expensive." → "It's less than a dollar a day, and you never have to drag a can again."

TIPS
• Smile, step back from the door, keep it under 30 seconds.
• Best times: 4–7 PM weekdays, 10 AM–2 PM Saturdays.
• Mark "No soliciting" houses as Do not knock and move on.`;

export async function getSetting(key: string, fallback = "") {
  const sql = await db();
  const [r] = await sql<{ value: string }[]>`select value from settings where key = ${key}`;
  return r?.value ?? fallback;
}
