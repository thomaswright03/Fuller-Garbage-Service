import "server-only";
import { db } from "./db";
import { payroll } from "./pay";
import { addDays, startOfWeek, todayISO } from "./util";
import { knockBoundary, stragglerCount, unstaffedZoneCount, zoneRules } from "./zones";

export type Issue = { key: string; level: "red" | "yellow"; n: number; title: string; why: string; fix: string; href: string; items?: string[] };

/** What's holding the business back right now, worst first. Each issue links to where you fix it. */
export async function bottlenecks(): Promise<Issue[]> {
  const sql = await db();
  const today = todayISO();
  const { cap, minSize } = await zoneRules();
  const out: Issue[] = [];
  const add = (i: Issue) => { if (i.n > 0) out.push(i); };

  const stragglers = await stragglerCount();
  add({ key: "stragglers", level: "red", n: stragglers, title: `${stragglers} ${stragglers === 1 ? "house has" : "houses have"} no zone`, why: "Nobody will roll their cans until they're in a zone.", fix: "Put them in a zone", href: "/owner/zones/stragglers" });

  const noCrew = await unstaffedZoneCount();
  const noCrewNames = (await sql<{ name: string }[]>`select z.name from zones z where not exists (select 1 from employee_zones ez join users u on u.id = ez.user_id where ez.zone_id = z.id and u.active) order by z.name`).map((r) => r.name);
  add({ key: "nocrew", level: "red", n: noCrew, title: `${noCrew} ${noCrew === 1 ? "zone has" : "zones have"} no can crew`, why: "Those houses get missed on pickup day.", fix: "Assign crew", href: "/owner/zones/crew", items: noCrewNames });

  const [{ open }] = await sql<{ open: number }[]>`select count(*)::int as open from problem_reports where status = 'open'`;
  add({ key: "problems", level: "red", n: open, title: `${open} customer ${open === 1 ? "problem" : "problems"} still open`, why: "Reported by the crew and not handled yet.", fix: "See problems", href: "/owner/problems" });

  // Crew still owed for the last finished pay period after pay day.
  const d = Number(today.slice(8, 10));
  if (d >= 10) {
    const [y, m] = today.split("-").map(Number);
    const from = new Date(Date.UTC(y, m - 2, 10)).toISOString().slice(0, 10), to = new Date(Date.UTC(y, m - 1, 9)).toISOString().slice(0, 10);
    const lines = (await payroll(from, to)).filter((l) => l.earned > 0);
    const paid = await sql<{ user_id: number; amt: number }[]>`select user_id, sum(amount)::float as amt from payouts where note like ${"%(period:" + from + ")"} group by user_id`;
    const unpaid = lines.filter((l) => l.earned - (paid.find((p) => p.user_id === l.user_id)?.amt || 0) > 0.009);
    add({ key: "unpaid", level: "red", n: unpaid.length, title: `${unpaid.length} ${unpaid.length === 1 ? "person hasn't" : "people haven't"} been paid for last period`, why: `Pay day was the 10th. Late pay is how you lose crew.`, fix: "Open Payouts", href: "/owner/payouts", items: unpaid.map((u) => u.name) });
  }

  const zones = await sql<{ name: string; n: number }[]>`select z.name, (select count(*)::int from clients c where c.zone_id = z.id and c.status <> 'cancelled') as n from zones z`;
  const over = zones.filter((z) => z.n > cap), under = zones.filter((z) => z.n > 0 && z.n < minSize);
  add({ key: "over", level: "yellow", n: over.length, title: `${over.length} ${over.length === 1 ? "zone is" : "zones are"} over ${cap} houses`, why: "A run takes longer than one crew member's shift.", fix: "Split or move houses", href: "/owner/zones/stragglers", items: over.map((z) => `${z.name} (${z.n})`) });
  add({ key: "under", level: "yellow", n: under.length, title: `${under.length} ${under.length === 1 ? "zone is" : "zones are"} under ${minSize} houses`, why: "Paying a full run for a handful of houses.", fix: "Merge or move houses", href: "/owner/zones/crew", items: under.map((z) => `${z.name} (${z.n})`) });

  // Crew carrying much more than everyone else this week.
  const runs = await sql<{ name: string; runs: number }[]>`
    select u.name, count(distinct (c.zone_id, s.service_date, s.kind))::int as runs from services s join clients c on c.id = s.client_id join users u on u.id = s.user_id
    where s.service_date >= ${startOfWeek(today)} and s.status = 'done' and u.role = 'employee' group by u.name`;
  const sorted = runs.map((r) => r.runs).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const heavy = runs.filter((r) => r.runs >= 4 && r.runs > median * 1.5);
  add({ key: "heavy", level: "yellow", n: heavy.length, title: `${heavy.length} crew ${heavy.length === 1 ? "member is" : "members are"} carrying most of the runs`, why: "If they quit or get sick, those zones stop.", fix: "Spread zones out", href: "/owner/crew/status", items: heavy.map((h) => `${h.name} (${h.runs} runs this week)`) });

  const [{ skipped }] = await sql<{ skipped: number }[]>`select count(*)::int as skipped from services where status = 'skipped' and service_date >= ${addDays(today, -6)}`;
  add({ key: "skipped", level: "yellow", n: skipped, title: `${skipped} stops skipped in the last 7 days`, why: "Each one is a customer who might cancel.", fix: "See status", href: "/owner/crew/status" });

  const idle = (await sql<{ name: string }[]>`select name from users u where active and role = 'knocker' and not exists (select 1 from knocker_turfs k where k.user_id = u.id) order by name`).map((r) => r.name);
  add({ key: "idle", level: "yellow", n: idle.length, title: `${idle.length} door ${idle.length === 1 ? "knocker has" : "knockers have"} no area`, why: "They might knock the same streets as someone else.", fix: "Assign an area", href: "/owner/knocking/areas", items: idle });

  if (!(await knockBoundary())) add({ key: "boundary", level: "yellow", n: 1, title: "No general knocking boundary", why: "Knocking areas can't be drawn without it.", fix: "Draw it", href: "/owner/knocking/areas" });

  const noPay = (await sql<{ name: string }[]>`select name from users where active and role in ('employee', 'knocker') and coalesce(payout_method, '') = '' order by name`).map((r) => r.name);
  add({ key: "nopay", level: "yellow", n: noPay.length, title: `${noPay.length} ${noPay.length === 1 ? "person has" : "people have"} no payment method`, why: "You won't know how to pay them on the 10th.", fix: "Open Employees", href: "/owner/people", items: noPay });

  const [{ waiting, expired }] = await sql<{ waiting: number; expired: number }[]>`
    select count(*) filter (where used_at is null and revoked_at is null and expires_at > now())::int as waiting,
      count(*) filter (where used_at is null and revoked_at is null and expires_at <= now() and expires_at > now() - interval '30 days')::int as expired from invites`;
  add({ key: "expired", level: "yellow", n: expired, title: `${expired} sign-up ${expired === 1 ? "link" : "links"} expired unused`, why: "Someone you hired never finished signing up.", fix: "Send a new link", href: "/owner/people" });
  add({ key: "waiting", level: "yellow", n: waiting, title: `${waiting} new ${waiting === 1 ? "hire hasn't" : "hires haven't"} signed up yet`, why: "Their link is still waiting.", fix: "Open Employees", href: "/owner/people" });

  return out.sort((a, b) => (a.level === b.level ? b.n - a.n : a.level === "red" ? -1 : 1));
}
