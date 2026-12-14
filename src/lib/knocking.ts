import "server-only";
import { db } from "./db";
import { TZ, addDays, cents, sumMoney, startOfMonth, startOfWeek, todayISO } from "./util";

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
  // Ranked on signups only. Ties go to whoever reached that count first, then by name.
  return sql<{ id: number; name: string; avatar: string | null; signups: number }[]>`
    select u.id, case when u.use_nickname and coalesce(u.nickname, '') <> '' then u.nickname else u.name end as name, u.avatar,
      count(l.id) filter (where l.status = 'client')::int as signups,
      max(l.created_at) filter (where l.status = 'client') as last_signup
    from users u
    left join leads l on l.knocked_by = u.id and (l.created_at at time zone ${TZ})::date >= ${from}
    where u.active
    group by u.id, u.name, u.avatar, u.nickname, u.use_nickname
    having count(l.id) > 0 or bool_or(u.role = 'knocker')
    order by signups desc, last_signup asc nulls last, 2`;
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
    return { ...c, months, earned: cents(months * rate) };
  });
  const [p] = await sql<{ paid: number }[]>`select coalesce(sum(amount), 0)::float as paid from payouts where user_id = ${userId} and kind = 'royalty'`;
  const earned = sumMoney(rows.map((r) => r.earned));
  const active = rows.filter((r) => r.status === "active").length;
  return { clients: rows, earned, paid: p.paid, owed: cents(earned - p.paid), active, monthly: cents(active * rate) };
}


export async function getSetting(key: string, fallback = "") {
  const sql = await db();
  const [r] = await sql<{ value: string }[]>`select value from settings where key = ${key}`;
  return r?.value ?? fallback;
}
