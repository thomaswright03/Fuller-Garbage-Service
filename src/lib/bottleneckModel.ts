import { WEEKS_PER_MONTH } from "./util";

/** The numbers the pipe runs on. The page starts every one at the live value; the sliders change them. */
export type PipeInputs = {
  knockers: number;
  /** Doors one knocker knocks on a day they go out. */
  doorsDay: number;
  /** Days a week each knocker goes out. */
  days: number;
  /** % of doors where someone answers. */
  answer: number;
  /** % of answered doors that sign up. */
  close: number;
  /** % of new sign-ups who pay their first bill. */
  firstPay: number;
  /** % of customers who stay each month. */
  keep: number;
  /** Customers right now. */
  active: number;
  /** Zones that have a can crew member. */
  zones: number;
  price: number;
  firstAmt: number;
  monthlyAmt: number;
  runPay: number;
};

/** Things the sliders don't move: targets and settings. */
export type PipeFixed = {
  /** Average daily knock goal across knockers. */
  goal: number;
  answerTarget: number;
  closeTarget: number;
  /** Houses per zone. */
  cap: number;
  /** Other costs this month (the expenses you entered). */
  expenses: number;
};

export type StageKey = "doors" | "answer" | "close" | "firstPay" | "keep" | "crew" | "cash";
export type Stage = { key: StageKey; name: string; /** 0..1: the share of the flow this stretch lets through. */ width: number; headline: string; fact: string; why: string; fix: string; href: string };

const RUNS_PER_WEEK = 2; // every zone gets a curb run and a back-up run each pickup week
const clamp01 = (x: number) => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));
const usd = (x: number) => (x < 0 ? "−$" : "$") + Math.abs(Math.round(x)).toLocaleString("en-US");
const n1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString("en-US");
const plural = (n: number, one: string, many: string) => (Math.round(n) === 1 ? one : many);

/**
 * One month through the pipe. Every stretch is the share of the flow it lets through (1 = wide open):
 * knocking against the knock goal, answer and close rates against their targets, the share of sign-ups
 * who pay, the share of new customers left after cancellations, the share who fit in a crewed zone,
 * and the share of payday that the money coming in covers. The narrowest one is the bottleneck.
 */
export function runPipe(v: PipeInputs, f: PipeFixed) {
  const doorsMo = v.knockers * v.doorsDay * v.days * WEEKS_PER_MONTH;
  const answered = doorsMo * (v.answer / 100);
  const signups = answered * (v.close / 100);
  const newPaid = signups * (v.firstPay / 100);
  const lost = v.active * (1 - v.keep / 100);
  const spots = v.zones * f.cap;
  const room = spots - v.active;
  const placed = Math.max(0, Math.min(newPaid, room));
  const crewCost = v.zones * RUNS_PER_WEEK * WEEKS_PER_MONTH * v.runPay;
  const knockCost = newPaid * v.firstAmt + v.active * v.monthlyAmt;
  const moneyIn = (v.active + newPaid) * v.price;
  const moneyOut = crewCost + knockCost + f.expenses;
  const net = moneyIn - moneyOut;
  const growth = placed - lost;

  const R = Math.round;
  const stages: Stage[] = [
    {
      key: "doors", name: "Doors knocked", width: f.goal > 0 ? clamp01(v.knockers > 0 && v.days > 0 ? v.doorsDay / f.goal : 0) : 1,
      headline: `${R(doorsMo).toLocaleString("en-US")} doors a month`,
      fact: `${v.knockers} ${plural(v.knockers, "knocker", "knockers")} × ${v.doorsDay} doors a day × ${v.days} ${plural(v.days, "day", "days")} a week. The knock goal is ${R(f.goal)} a day.`,
      why: v.knockers < 1 ? "Nobody is knocking, so no new customers are coming in." : `Knockers are hitting ${v.doorsDay} doors a day against a goal of ${R(f.goal)}. More doors is the fastest way to more customers.`,
      fix: "Open Leaderboard", href: "/owner/leaderboard",
    },
    {
      key: "answer", name: "Someone answers", width: clamp01(v.answer / f.answerTarget),
      headline: `${R(answered).toLocaleString("en-US")} answer`,
      fact: `${v.answer}% of doors open. The target is ${f.answerTarget}%.`,
      why: `Only ${v.answer}% of doors open, against a target of ${f.answerTarget}%. Try knocking at a different time of day.`,
      fix: "Open Pins map", href: "/owner/knocking",
    },
    {
      key: "close", name: "They sign up", width: clamp01(v.close / f.closeTarget),
      headline: `${n1(signups)} sign up`,
      fact: `${v.close}% of people who answer sign up. The target is ${f.closeTarget}%.`,
      why: `Only ${v.close}% of people who answer sign up, against a target of ${f.closeTarget}%. The pitch is where to work.`,
      fix: "Open Leaderboard", href: "/owner/leaderboard",
    },
    {
      key: "firstPay", name: "They pay their first bill", width: clamp01(v.firstPay / 100),
      headline: `${n1(newPaid)} pay`,
      fact: `${v.firstPay}% of sign-ups pay their first bill. The rest come off the routes.`,
      why: `${100 - v.firstPay}% of sign-ups never pay their first bill, so ${n1(signups - newPaid)} of every month's sign-ups are lost before they start.`,
      fix: "Open Payments", href: "/owner/payments",
    },
    {
      key: "keep", name: "Customers stay", width: newPaid > 0 ? clamp01((newPaid - lost) / newPaid) : lost > 0 ? 0 : 1,
      headline: `${n1(lost)} cancel a month`,
      fact: `${v.keep}% of your ${v.active} ${plural(v.active, "customer", "customers")} stay each month. Cancellations cancel out new customers one for one.`,
      why: `About ${n1(lost)} customers cancel a month, which eats ${newPaid > 0 ? R(clamp01(lost / newPaid) * 100) + "% of" : "all of"} the ${n1(newPaid)} new ones knocking brings in.`,
      fix: "Open Customers", href: "/owner/customers",
    },
    {
      key: "crew", name: "A crewed zone has room", width: newPaid > 0 ? clamp01(room / newPaid) : room >= 0 ? 1 : 0,
      headline: room >= 0 ? `${R(room)} open ${plural(room, "spot", "spots")}` : `${R(-room)} over`,
      fact: `${v.zones} crewed ${plural(v.zones, "zone", "zones")} × ${f.cap} houses = ${spots} spots for ${v.active} ${plural(v.active, "customer", "customers")}.`,
      why: room < 0 ? `You have ${v.active} customers and only ${spots} spots in crewed zones, so ${R(-room)} houses have nobody to roll their cans.` : `Knocking brings in about ${n1(newPaid)} paying customers a month, and crewed zones only have ${R(room)} open ${plural(room, "spot", "spots")}. The rest would have nobody to roll their cans.`,
      fix: "Assign crew to a zone", href: "/owner/zones/crew",
    },
    {
      key: "cash", name: "Cash covers the 10th", width: moneyOut > 0 ? clamp01(moneyIn / moneyOut) : 1,
      headline: `${usd(net)} left over`,
      fact: `${usd(moneyIn)} in on the 1st. ${usd(moneyOut)} out on the 10th: ${usd(crewCost)} crew, ${usd(knockCost)} knockers${f.expenses > 0 ? `, ${usd(f.expenses)} other costs` : ""}.`,
      why: `Customers bring in ${usd(moneyIn)}, but payday costs ${usd(moneyOut)}. You would be ${usd(-net).replace("−", "")} short on the 10th.`,
      fix: "Open Payouts", href: "/owner/payouts",
    },
  ];

  let worst = 0;
  stages.forEach((s, i) => { if (s.width < stages[worst].width - 1e-9) worst = i; });
  // Anything letting 97% or more through isn't worth calling a bottleneck.
  const bottleneck = stages[worst].width < 0.97 ? stages[worst] : null;

  return { stages, bottleneck, doorsMo, answered, signups, newPaid, lost, room, placed, growth, moneyIn, moneyOut, crewCost, knockCost, net };
}

/** Customers after `months` more months of the same numbers (zones fill up, cancellations grow with the base). */
export function project(v: PipeInputs, f: PipeFixed, months = 3) {
  let active = v.active;
  for (let i = 0; i < months; i++) active = Math.max(0, active + runPipe({ ...v, active }, f).growth);
  return active;
}
