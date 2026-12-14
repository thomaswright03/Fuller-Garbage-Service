import "server-only";
import { db } from "./db";
import { knockPlan, payroll } from "./pay";
import { ownerSettings } from "./owner";
import type { PipeFixed, PipeInputs } from "./bottleneckModel";
import { TZ, addDays, startOfMonth, startOfWeek, todayISO } from "./util";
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

/** Default targets for the two door rates, until the owner sets their own in Settings. */
export const PIPE_TARGETS = { answer: 50, close: 10 };

/**
 * Live starting numbers for the Bottleneck pipe, each from the page that owns it: pins from the last
 * 4 weeks, the Payments ticks, customers, crewed zones, pay plans and Settings. `noData` lists the
 * numbers that have nothing behind them yet (those start at their target instead of zero).
 */
export async function pipeInputs(): Promise<{ live: PipeInputs; fixed: PipeFixed; noData: (keyof PipeInputs)[] }> {
  const sql = await db();
  const st = await ownerSettings();
  const today = todayISO();
  const since = addDays(today, -27);
  const noData: (keyof PipeInputs)[] = [];

  const knockers = await sql<{ knock_goal: number; knock_first: number | null; royalty_monthly: number }[]>`
    select knock_goal, knock_first::float, royalty_monthly::float from users where active and role = 'knocker'`;
  const [k] = await sql<{ doors: number; answered: number; signups: number; knocker_days: number; who: number }[]>`
    select count(*)::int as doors,
      count(*) filter (where status not in ('not_home', 'no_knock'))::int as answered,
      count(*) filter (where status = 'client')::int as signups,
      count(distinct (knocked_by, (created_at at time zone ${TZ})::date))::int as knocker_days,
      count(distinct knocked_by)::int as who
    from leads where knocked_by is not null and (created_at at time zone ${TZ})::date >= ${since}`;
  const people = Math.max(knockers.length, k.who);
  const goal = knockers.length ? knockers.reduce((a, u) => a + (Number(u.knock_goal) || 30), 0) / knockers.length : 30;
  const plans = knockers.map(knockPlan);
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, x) => a + x, 0) / xs.length) * 100) / 100 : 0);

  const targets = Object.fromEntries((await sql<{ key: string; value: string }[]>`select key, value from settings where key in ('bn_answer_target', 'bn_close_target')`).map((r) => [r.key, Number(r.value)]));
  const answerTarget = targets.bn_answer_target > 0 ? targets.bn_answer_target : PIPE_TARGETS.answer;
  const closeTarget = targets.bn_close_target > 0 ? targets.bn_close_target : PIPE_TARGETS.close;

  let answer = answerTarget, close = closeTarget;
  if (k.doors > 0) answer = Math.round((k.answered / k.doors) * 100); else noData.push("answer");
  if (k.answered > 0) close = Math.round((k.signups / k.answered) * 1000) / 10; else noData.push("close");

  // Sign-ups whose first bill has come due (the sign-up month is free; the bill is late after the grace day).
  const due = Number(today.slice(8, 10)) >= st.unpaid_off_day ? startOfMonth(today) : startOfMonth(addDays(startOfMonth(today), -1));
  const [fp] = await sql<{ n: number; paid: number }[]>`
    select count(*)::int as n, count(*) filter (where exists (select 1 from payments p where p.client_id = c.id))::int as paid
    from clients c where coalesce(c.start_date, c.created_at::date) < ${due} and coalesce(c.start_date, c.created_at::date) >= ${addDays(due, -120)}`;
  let firstPay = 100;
  if (fp.n > 0) firstPay = Math.round((fp.paid / fp.n) * 100); else noData.push("firstPay");

  const [c] = await sql<{ active: number; gone: number }[]>`
    select count(*) filter (where status = 'active')::int as active,
      count(*) filter (where status = 'cancelled' and ended_on >= ${addDays(today, -29)})::int as gone from clients`;
  let keep = 100;
  if (c.active + c.gone > 0) keep = Math.round((c.active / (c.active + c.gone)) * 1000) / 10; else noData.push("keep");

  const [z] = await sql<{ n: number }[]>`
    select count(*)::int as n from zones z where exists (select 1 from employee_zones ez join users u on u.id = ez.user_id where ez.zone_id = z.id and u.active)`;
  const [e] = await sql<{ amt: number }[]>`select coalesce(sum(amount), 0)::float as amt from expenses where spent_on >= ${startOfMonth(today)}`;

  return {
    live: {
      knockers: knockers.length,
      doorsDay: k.knocker_days ? Math.round(k.doors / k.knocker_days) : 0,
      days: k.knocker_days && people ? Math.min(7, Math.round((k.knocker_days / people / 4) * 2) / 2) : 0,
      answer, close, firstPay, keep,
      active: c.active,
      zones: z.n,
      price: st.monthly_price,
      firstAmt: avg(plans.map((p) => p.first)),
      monthlyAmt: avg(plans.map((p) => p.monthly)),
      runPay: st.zone_run_pay,
    },
    fixed: { goal, answerTarget, closeTarget, cap: st.zone_cap, expenses: e.amt },
    noData,
  };
}
