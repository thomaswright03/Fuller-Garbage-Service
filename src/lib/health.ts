import "server-only";
import { db } from "./db";
import { BRAND, emailOn, smsOn } from "./notify";
import { missedNotices } from "./customer";
import { stripeOn } from "./stripe";
import { SWITCHES, SWITCH_LABEL, type Switch } from "./switches";
import { currentPay, periodPay } from "./payouts";
import { todayISO } from "./util";

/**
 * Live checks behind the status page (/admin and /admin/status.json). Every status here comes from a real
 * check made at that moment: a database read, or a read-only call to the outside service. Nothing is sent,
 * nobody is charged, and the only thing written is one settings row that remembers when each check last passed.
 */
export type Status = "ok" | "warning" | "down" | "unknown";
export type Tier = "important" | "key" | "basic";
export type Fn = { tier: Tier; name: string; status: Status; last_checked: string; last_success: string | null; next_expected_run: string | null; detail: string };
export type Report = { product: string; checked_at: string; overall: Status; functions: Fn[] };

type Result = { status: Status; label?: string; detail?: string; lastSuccess?: string | Date | null; next?: string | null };
type Check = { id: string; tier: Tier; name: string; run: () => Promise<Result> };

const TIMEOUT = 6000;
const RANK: Record<Status, number> = { ok: 0, unknown: 1, warning: 2, down: 3 };
export const worst = (list: Status[]): Status => list.reduce<Status>((a, b) => (RANK[b] > RANK[a] ? b : a), "ok");

const timed = <T>(p: Promise<T>, ms = TIMEOUT): Promise<T> =>
  Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error(`No answer in ${ms / 1000} seconds`)), ms))]);
const why = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 160);
const iso = (d: string | Date | null | undefined) => (d ? new Date(d).toISOString() : null);

/** A read-only GET to an outside service. */
async function get(url: string, headers: Record<string, string> = {}) {
  const r = await fetch(url, { headers: { "User-Agent": "GarbageServiceStatus/1.0", ...headers }, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT) });
  return { status: r.status, body: (await r.text()).slice(0, 400) };
}

/** Open (not dismissed) failures of these kinds in the last day. */
async function recentFailures(kinds: string[]): Promise<{ n: number; last: string | null }> {
  const sql = await db();
  const [r] = await sql<{ n: number; last: string | null }[]>`select count(*)::int as n, (array_agg(what order by created_at desc))[1] as last from failures where kind in ${sql(kinds)} and resolved_at is null and created_at > now() - interval '24 hours'`;
  return r;
}
async function isStopped(k: Switch): Promise<boolean> {
  const sql = await db();
  const [r] = await sql<{ value: string }[]>`select value from settings where key = ${"stop_" + k}`;
  return r?.value === "1";
}

const GB = 1024 ** 3;
const BACKUP_STALE_DAYS = 8;
/**
 * Neon free plan limits, per project (neon.com/docs/introduction/plans, read 2026-12-14): 100 compute hours and
 * 5 GB of data sent a month, 1 GB of storage. Over the compute or data limit, Neon suspends the database until
 * the next month. On a paid plan set NEON_PLAN=paid in Vercel and these rows only report the numbers.
 */
export const NEON_LIMITS = { computeHours: 100, transferGb: 5, storageGb: 1 };
const paidPlan = () => (process.env.NEON_PLAN || "").toLowerCase() === "paid";
const round1 = (n: number) => (n >= 10 ? String(Math.round(n)) : n >= 1 ? n.toFixed(1) : n.toFixed(2));

type NeonUsage = { computeHours: number | null; transferGb: number | null; start: string | null; end: string | null };
let neonCache: { at: number; value: Promise<NeonUsage | { skip: string }> } | null = null;
/** This month's usage for the Neon project, read from Neon's API (read-only). Both rows share one call. */
function neonUsage(): Promise<NeonUsage | { skip: string }> {
  const key = process.env.NEON_API_KEY, project = process.env.NEON_PROJECT_ID;
  if (!key || !project) return Promise.resolve({ skip: "Add NEON_API_KEY and NEON_PROJECT_ID in Vercel and this row tracks it. Until then, check Usage in the Neon dashboard." });
  if (neonCache && Date.now() - neonCache.at < 5000) return neonCache.value;
  const value = (async (): Promise<NeonUsage | { skip: string }> => {
    const r = await fetch(`https://console.neon.tech/api/v2/projects/${encodeURIComponent(project)}`, { headers: { Authorization: `Bearer ${key}`, Accept: "application/json", "User-Agent": "GarbageServiceStatus/1.0" }, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT) });
    if (!r.ok) return { skip: `Neon refused the usage request (${r.status}). Check NEON_API_KEY and NEON_PROJECT_ID in Vercel.` };
    const p = ((await r.json()) as { project?: Record<string, unknown> }).project ?? {};
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    const secs = num(p.compute_time_seconds), bytes = num(p.data_transfer_bytes);
    return { computeHours: secs == null ? null : secs / 3600, transferGb: bytes == null ? null : bytes / GB, start: typeof p.consumption_period_start === "string" ? p.consumption_period_start : null, end: typeof p.consumption_period_end === "string" ? p.consumption_period_end : null };
  })();
  neonCache = { at: Date.now(), value };
  return value;
}

/**
 * One usage row: how much is used, of how much, and whether the month is on course to run out.
 * OK under 70%; Warning from 70%, or when the pace so far would pass the limit before the month ends; Down from 95%.
 */
export function meter(used: number, limit: number, unit: string, what: string, monthly: boolean, period?: { start: string | null; end: string | null }, now = Date.now()): Result {
  const label = paidPlan() ? `${round1(used)} ${unit}` : `${round1(used)} of ${limit} ${unit} (${Math.round((used / limit) * 100)}%)`;
  if (paidPlan()) return { status: "ok", label };
  const share = used / limit;
  let projected: number | null = null;
  if (monthly && period?.start && period.end) {
    const a = new Date(period.start).getTime(), b = new Date(period.end).getTime();
    // Too early in the month to judge a pace from (under two days in).
    if (b > a && now - a > 2 * 86400000 && now < b) projected = (used / (now - a)) * (b - a);
  }
  if (share >= 0.95) return { status: "down", label, detail: `Nearly all of this month's ${limit} ${unit} ${what}. Upgrade the Neon plan now.` };
  if (share >= 0.7) return { status: "warning", label, detail: `Over 70% of the ${limit} ${unit} ${what}. Upgrade the Neon plan before it runs out.` };
  if (projected != null && projected > limit) return { status: "warning", label, detail: `At this pace the month ends at about ${round1(projected)} ${unit}, past the ${limit} ${unit} ${what}. Upgrade the Neon plan.` };
  return { status: "ok", label };
}

const CHECKS: Check[] = [
  {
    id: "signups", tier: "important", name: "Door knockers can sign up customers",
    run: async () => {
      const sql = await db();
      const [r] = await sql<{ last: Date | null; n: number }[]>`select max(created_at) as last, count(*)::int as n from clients`;
      await sql`select 1 from leads limit 1`;
      const [k] = await sql<{ n: number }[]>`select count(*)::int as n from users where role in ('knocker','owner') and active`;
      if (!k.n) return { status: "down", detail: "Nobody can sign in to knock doors. Add a door knocker in Employees.", lastSuccess: r.last };
      return { status: "ok", lastSuccess: r.last };
    },
  },
  {
    id: "welcome", tier: "important", name: "New customers get their sign-up email and text",
    run: async () => {
      const f = await recentFailures(["email", "text"]);
      const sql = await db();
      const [last] = await sql<{ at: Date | null }[]>`select max(created_at) as at from customer_tokens`.catch(() => [{ at: null }]);
      if (!emailOn()) return { status: "down", detail: "Email isn't set up, so no sign-up emails go out. Add RESEND_API_KEY in Vercel." };
      if (await isStopped("emails")) return { status: "warning", detail: "Customer emails are stopped by an owner. Start them again in owner Settings.", lastSuccess: last?.at };
      if (f.n >= 3) return { status: "down", detail: `${f.n} emails or texts failed in the last day. Latest: ${f.last}. Open owner Settings, Needs a look.`, lastSuccess: last?.at };
      if (f.n > 0) return { status: "warning", detail: `${f.n} email or text failed in the last day: ${f.last}. Open owner Settings, Needs a look.`, lastSuccess: last?.at };
      if (!smsOn()) return { status: "warning", detail: "Texts aren't set up, so customers only get the email. Add the three TWILIO settings in Vercel.", lastSuccess: last?.at };
      if (await isStopped("texts")) return { status: "warning", detail: "The sign-up text is stopped by an owner. Start it again in owner Settings.", lastSuccess: last?.at };
      return { status: "ok", lastSuccess: last?.at };
    },
  },
  {
    id: "crew", tier: "important", name: "Can crew can open routes and check off houses",
    run: async () => {
      const sql = await db();
      const [r] = await sql<{ last: Date | null }[]>`select max(created_at) as last from services`;
      await sql`select 1 from zones limit 1`;
      const [c] = await sql<{ n: number }[]>`select count(*)::int as n from users where role in ('employee','owner') and active`;
      if (!c.n) return { status: "down", detail: "Nobody can sign in to the crew side. Add a can crew member in Employees.", lastSuccess: r.last };
      return { status: "ok", lastSuccess: r.last };
    },
  },
  {
    id: "updates", tier: "important", name: "Customers get an email when their cans go out and come back",
    run: async () => {
      const sql = await db();
      const [last] = await sql<{ at: Date | null }[]>`select max(sent_at) as at from customer_notices`.catch(() => [{ at: null }]);
      if (!emailOn()) return { status: "down", detail: "Email isn't set up, so no can updates go out. Add RESEND_API_KEY in Vercel." };
      if (await isStopped("emails")) return { status: "warning", detail: "Customer emails are stopped by an owner. Start them again in owner Settings.", lastSuccess: last?.at };
      const waiting = (await missedNotices(50)).length;
      if (waiting > 0) return { status: "warning", detail: `${waiting} can update email${waiting === 1 ? " has" : "s have"} not gone out yet. They are sent with the crew's next tap; if this number stays, check Resend.`, lastSuccess: last?.at };
      return { status: "ok", lastSuccess: last?.at };
    },
  },
  {
    id: "cards", tier: "important", name: "Customers can pay by card and autopay renews",
    run: async () => {
      const sql = await db();
      const [p] = await sql<{ last: Date | null }[]>`select max(created_at) as last from payments where method = 'Card'`;
      if (!stripeOn()) return { status: "down", detail: "Card payments aren't set up. Add STRIPE_SECRET_KEY in Vercel.", lastSuccess: p.last };
      const f = await recentFailures(["payment_hook", "autopay"]);
      if (f.n > 0) return { status: "down", detail: `${f.n} card payment or autopay problem${f.n === 1 ? "" : "s"} in the last day. Latest: ${f.last}. Open owner Settings, Needs a look.`, lastSuccess: p.last };
      if (await isStopped("payments")) return { status: "warning", detail: "Card payments are stopped by an owner. Start them again in owner Settings.", lastSuccess: p.last };
      const [m] = await sql<{ n: number }[]>`select count(distinct c.id)::int as n from payments p join clients c on c.id = p.client_id
        where p.note = 'Paid online, autopay set up' and p.paid_on > current_date - 60 and c.stripe_subscription_id is null and c.status = 'active'
          and not exists (select 1 from settings s where s.key = 'autopay_ok:' || c.id)`;
      if (m.n > 0) return { status: "warning", detail: `${m.n} customer${m.n === 1 ? "" : "s"} paid with autopay ticked but autopay isn't running. Open owner Settings, Needs a look.`, lastSuccess: p.last };
      return { status: "ok", lastSuccess: p.last };
    },
  },
  {
    id: "payouts", tier: "important", name: "Employee pay can be worked out for the next payday",
    run: async () => {
      const pay = currentPay(todayISO());
      await periodPay(pay);
      // Payday is 9am Phoenix time on that date (Phoenix has no daylight saving: UTC-7).
      return { status: "ok", next: `${pay}T16:00:00.000Z` };
    },
  },

  {
    id: "stripe", tier: "key", name: "Stripe (card payments) answers",
    run: async () => {
      const key = process.env.STRIPE_SECRET_KEY;
      if (!key) return { status: "down", detail: "Not set up. Add STRIPE_SECRET_KEY in Vercel." };
      const r = await get("https://api.stripe.com/v1/customers?limit=1", { Authorization: `Bearer ${key}` });
      if (r.status === 200) return { status: "ok" };
      if (r.status === 401) return { status: "down", detail: "Stripe refused the key. Make a new secret key in Stripe and put it in Vercel as STRIPE_SECRET_KEY." };
      if (r.status === 403) return { status: "warning", detail: "Stripe knows the key but it can't read customers. Check the key's permissions in Stripe." };
      return { status: "down", detail: `Stripe answered ${r.status}. Check status.stripe.com.` };
    },
  },
  {
    id: "hook", tier: "key", name: "Stripe tells us about payments",
    run: async () => {
      const sql = await db();
      const [ok] = await sql<{ value: string }[]>`select value from settings where key = 'hook_last_ok'`;
      const last = ok?.value || null;
      if (!process.env.STRIPE_WEBHOOK_SECRET) return { status: "down", detail: "Not set up, so autopay charges would not be recorded. Add STRIPE_WEBHOOK_SECRET in Vercel.", lastSuccess: last };
      const f = await recentFailures(["payment_hook"]);
      if (f.n > 0) return { status: "down", detail: `${f.n} message${f.n === 1 ? "" : "s"} from Stripe could not be handled in the last day. Latest: ${f.last}. Stripe keeps retrying for 3 days; open owner Settings, Needs a look.`, lastSuccess: last };
      if (!last) return { status: "unknown", detail: "No message from Stripe has been handled since this check was added. It turns OK after the next card payment." };
      return { status: "ok", lastSuccess: last };
    },
  },
  {
    id: "resend", tier: "key", name: "Resend (email) answers",
    run: async () => {
      const key = process.env.RESEND_API_KEY;
      if (!key) return { status: "down", detail: "Not set up. Add RESEND_API_KEY in Vercel." };
      const r = await get("https://api.resend.com/domains", { Authorization: `Bearer ${key}` });
      // A send-only key is refused here by name, which still proves Resend is up and knows the key.
      if (r.status === 200 || /restricted_api_key/.test(r.body)) return { status: "ok" };
      if (r.status === 401 || r.status === 403 || r.status === 400) return { status: "down", detail: "Resend refused the key. Make a new API key in Resend and put it in Vercel as RESEND_API_KEY." };
      return { status: "down", detail: `Resend answered ${r.status}. Check resend-status.com.` };
    },
  },
  {
    id: "twilio", tier: "key", name: "Twilio (the sign-up text) answers",
    run: async () => {
      const sid = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN;
      if (!sid || !token || !process.env.TWILIO_FROM_NUMBER) return { status: "warning", detail: "Not set up, so no sign-up text goes out. Add the three TWILIO settings in Vercel." };
      const r = await get(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}.json`, { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` });
      if (r.status === 200) return /"status"\s*:\s*"active"/.test(r.body) ? { status: "ok" } : { status: "warning", detail: "Twilio answered, but the account isn't marked active. Check the Twilio console." };
      if (r.status === 401) return { status: "down", detail: "Twilio refused the account ID or token. Check TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN in Vercel." };
      return { status: "down", detail: `Twilio answered ${r.status}. Check status.twilio.com.` };
    },
  },
  {
    id: "geocode", tier: "key", name: "Address lookup (OpenStreetMap) answers",
    run: async () => {
      const r = await get("https://nominatim.openstreetmap.org/status?format=json");
      return r.status === 200 ? { status: "ok" } : { status: "down", detail: `The address lookup answered ${r.status}. Typing an address by hand still works; it usually comes back on its own.` };
    },
  },
  {
    id: "tiles", tier: "key", name: "Map pictures (OpenStreetMap) load",
    run: async () => {
      const r = await get("https://tile.openstreetmap.org/15/6190/13199.png");
      return r.status === 200 ? { status: "ok" } : { status: "down", detail: `The map picture server answered ${r.status}. Maps show a grey background until it is back; lists still work.` };
    },
  },

  {
    id: "db", tier: "basic", name: "Database",
    run: async () => {
      const sql = await db();
      await sql`select 1`;
      return { status: "ok" };
    },
  },
  {
    id: "signin", tier: "basic", name: "Sign-in",
    run: async () => {
      if (!process.env.AUTH_SECRET) return { status: "down", detail: "AUTH_SECRET is missing in Vercel, so nobody can sign in." };
      const sql = await db();
      const [o] = await sql<{ n: number }[]>`select count(*)::int as n from users where role = 'owner' and active`;
      if (!o.n) return { status: "down", detail: "There is no active owner account." };
      if (!/^\d{4}$/.test((process.env.PIN ?? "").trim())) return { status: "warning", detail: "No owner PIN is set, so customer and employee details can be edited without one. Add PIN in Vercel." };
      return { status: "ok" };
    },
  },
  {
    id: "mail", tier: "basic", name: "Email and text provider settings",
    run: async () => {
      const missing = [!process.env.RESEND_API_KEY && "RESEND_API_KEY", !process.env.EMAIL_FROM && "EMAIL_FROM", !process.env.TWILIO_ACCOUNT_SID && "TWILIO_ACCOUNT_SID", !process.env.TWILIO_AUTH_TOKEN && "TWILIO_AUTH_TOKEN", !process.env.TWILIO_FROM_NUMBER && "TWILIO_FROM_NUMBER"].filter(Boolean);
      return missing.length ? { status: "warning", detail: `Missing in Vercel: ${missing.join(", ")}.` } : { status: "ok" };
    },
  },
  {
    id: "backup", tier: "basic", name: "Latest backup",
    // What this app can see for itself: when an owner last used "Download a backup" in Settings. Neon's own rewind history isn't visible from here.
    run: async () => {
      const sql = await db();
      const [r] = await sql<{ value: string }[]>`select value from settings where key = 'last_backup'`;
      let at: string | null = null;
      try { at = r ? JSON.parse(r.value).at ?? null : null; } catch { at = null; }
      if (!at) return { status: "unknown", detail: "No backup has been downloaded yet. Use Download a backup in owner Settings. Neon also keeps a short rewind history of its own (6 hours on the free plan)." };
      const days = Math.floor((Date.now() - new Date(at).getTime()) / 86400000);
      if (days > BACKUP_STALE_DAYS) return { status: "warning", detail: `The last backup was downloaded ${days} days ago. Download a fresh one in owner Settings.`, lastSuccess: at };
      return { status: "ok", lastSuccess: at };
    },
  },
  {
    id: "alerts", tier: "key", name: "Owners are told when something fails",
    run: async () => {
      const sql = await db();
      const owners = await sql<{ name: string; has: boolean }[]>`select name, (nullif(trim(coalesce(email, '')), '') is not null) as has from users where role = 'owner' and active order by id`;
      const without = owners.filter((o) => !o.has).map((o) => o.name);
      if (!emailOn()) return { status: "warning", detail: "Email isn't set up, so owners can't be emailed when a payment, email or text fails." };
      if (owners.length && without.length === owners.length) return { status: "down", detail: "No owner has an email on their profile, so nobody is told when something fails. Add one on each owner's Employees page." };
      if (without.length) return { status: "warning", detail: `${without.join(" and ")} ${without.length === 1 ? "has" : "have"} no email on their profile and won't get failure alerts. Add one on their Employees page.` };
      return { status: "ok" };
    },
  },
  {
    id: "db_storage", tier: "basic", name: "Database storage",
    run: async () => {
      const sql = await db();
      const [r] = await sql<{ bytes: number }[]>`select pg_database_size(current_database())::float as bytes`;
      return meter(r.bytes / GB, NEON_LIMITS.storageGb, "GB", "of storage", false);
    },
  },
  {
    id: "db_compute", tier: "basic", name: "Database hours this month",
    run: async () => {
      const u = await neonUsage();
      if ("skip" in u) return { status: "unknown", detail: u.skip };
      if (u.computeHours == null) return { status: "unknown", detail: "Neon answered, but without this month's compute hours. Check Usage in the Neon dashboard." };
      return meter(u.computeHours, NEON_LIMITS.computeHours, "hours", "compute hours. When they run out, Neon switches the database off until next month", true, u);
    },
  },
  {
    id: "db_transfer", tier: "basic", name: "Database data sent this month",
    run: async () => {
      const u = await neonUsage();
      if ("skip" in u) return { status: "unknown", detail: u.skip };
      if (u.transferGb == null) return { status: "unknown", detail: "Neon answered, but without this month's data transfer. Check Usage in the Neon dashboard." };
      return meter(u.transferGb, NEON_LIMITS.transferGb, "GB", "of data sent. Past the limit, Neon switches the database off until next month", true, u);
    },
  },
  ...SWITCHES.map((k): Check => ({
    id: `switch_${k}`, tier: "basic", name: `Stop switch: ${SWITCH_LABEL[k].name.toLowerCase()}`,
    run: async () => ((await isStopped(k)) ? { status: "warning", detail: `Stopped by an owner. ${SWITCH_LABEL[k].off.replace(/^Stopped: /, "")} Start it again in owner Settings.` } : { status: "ok" }),
  })),
  {
    id: "version", tier: "basic", name: "Version running",
    run: async () => {
      const sha = (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7), built = process.env.BUILT_AT || null;
      if (!sha) return { status: "unknown", detail: "Not running on Vercel, so the version isn't known.", lastSuccess: built };
      return { status: "ok", detail: `Version ${sha}, built ${built ? new Date(built).toLocaleString("en-US", { timeZone: process.env.APP_TIMEZONE || "America/Phoenix", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "an unknown time"}.`, lastSuccess: built };
    },
  },
];

/** Runs every check at once. A check that throws or doesn't answer in time is Down; it never takes the page with it. */
export async function runChecks(): Promise<Report> {
  const now = new Date().toISOString();
  const results = await Promise.all(CHECKS.map(async (c) => {
    try {
      return await timed(c.run(), TIMEOUT + 1500);
    } catch (e) {
      return { status: "down", detail: `The check failed: ${why(e)}` } as Result;
    }
  }));
  // Remember when each check last passed, so a failing row can still say when it last worked.
  let seen: Record<string, string> = {};
  try {
    const sql = await timed(db(), 3000);
    const [r] = await timed(sql<{ value: string }[]>`select value from settings where key = 'health_last_ok'`, 3000);
    try { seen = r ? JSON.parse(r.value) : {}; } catch { seen = {}; }
    CHECKS.forEach((c, i) => { if (results[i].status === "ok") seen[c.id] = now; });
    await timed(sql`insert into settings (key, value) values ('health_last_ok', ${JSON.stringify(seen)}) on conflict (key) do update set value = excluded.value`, 3000);
  } catch { /* the database is down: last-success times are simply not known */ }
  const functions: Fn[] = CHECKS.map((c, i) => {
    const r = results[i];
    return { tier: c.tier, name: r.label ? `${c.name}: ${r.label}` : c.name, status: r.status, last_checked: now, last_success: iso(r.lastSuccess) ?? seen[c.id] ?? null, next_expected_run: r.next ?? null, detail: r.detail ?? "" };
  });
  // The top line is the worst status of any Important function.
  return { product: BRAND, checked_at: now, overall: worst(functions.filter((f) => f.tier === "important").map((f) => f.status)), functions };
}
