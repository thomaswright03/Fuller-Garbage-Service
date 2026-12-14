// A real browser walks the owner's main screens on a throwaway database. Run by scripts/e2e.sh (CI and local).
// It creates the first owner through the real setup form, so nothing here is seeded behind the app's back.
import { chromium } from "playwright";
import postgres from "postgres";

const B = process.env.E2E_URL || "http://localhost:3100";
const url = process.env.DATABASE_URL || "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("e2e only runs against a local throwaway database (DATABASE_URL on localhost).");

const sql = postgres(url, { onnotice: () => {} });
const tables = await sql`select quote_ident(tablename) as t from pg_tables where schemaname = 'public'`;
if (tables.length) await sql.unsafe(`truncate ${tables.map((x) => x.t).join(", ")} restart identity`);
await sql.end();

const problems = [];
let steps = 0;
const check = (ok, what) => { steps++; if (ok) console.log("ok  ", what); else { console.log("FAIL", what); problems.push(what); } };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
page.on("pageerror", (e) => problems.push(`Page error on ${page.url()}: ${e.message}`));
const text = () => page.innerText("body");
const noSideScroll = async (name) => check((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1, `${name}: no sideways scroll at 390px`);

// First owner through the setup form.
await page.goto(`${B}/login`);
await page.fill("input[name=code]", process.env.SETUP_CODE || "");
await page.fill("input[name=name]", "Test Owner");
await page.fill("input[name=username]", "owner");
await page.fill("input[name=password]", "e2e-password-1");
await page.getByRole("button", { name: "Create owner account" }).click();
await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15000 });
check(true, "first owner created through the setup form");

// Sign out and back in at the owner door.
await ctx.clearCookies();
await page.goto(`${B}/owner/login`);
await page.fill("input[name=username]", "owner");
await page.fill("input[type=password]", "wrong-password");
await page.locator("form button").last().click();
await page.waitForTimeout(1500);
check(page.url().includes("/owner/login"), "a wrong password does not sign in");
await page.fill("input[name=username]", "owner");
await page.fill("input[type=password]", "e2e-password-1");
await page.locator("form button").last().click();
await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 15000 });
check(true, "owner signs in at /owner/login");

// Every main owner screen opens, with its own tab title and no sideways scroll.
for (const [path, title] of [["/owner/zones", "Zones"], ["/owner/crew/status", "Status"], ["/owner/customers", "Customers"], ["/owner/people", "Employees"], ["/owner/payouts", "Payouts"], ["/owner/payments", "Payments"], ["/owner/settings", "Settings"]]) {
  const r = await page.goto(`${B}${path}`);
  await page.waitForTimeout(300);
  check(r.status() === 200 && !/Something went wrong/i.test(await text()), `${path} opens`);
  if (title) check((await page.title()).includes(title), `${path} has its own tab title`);
  await noSideScroll(path);
}

// Settings: Latest Update is there; the owner controls are hidden until the PIN.
let body = await text();
check(/Latest Update/.test(body) && /Frontend changes/.test(body), "Settings shows Latest Update with frontend changes");
const controls = () => page.locator("#stop-switches").count();
check((await controls()) === 0 && (await page.locator('a[href="/owner/backup"]').count()) === 0, "stop switches and backup are hidden before the PIN");
const locked = await page.request.get(`${B}/owner/backup`);
check(locked.status() === 403, "backup download is refused before the PIN");
await page.fill("input[name=pin]", "0000");
await page.getByRole("button", { name: "Unlock" }).click();
await page.waitForTimeout(1200);
check((await controls()) === 0, "a wrong PIN unlocks nothing");
await page.fill("input[name=pin]", process.env.PIN || "");
await page.getByRole("button", { name: "Unlock" }).click();
await page.waitForSelector("#stop-switches", { timeout: 10000 });
body = await text();
check((await controls()) === 1 && (await page.locator("#deleted").count()) === 1 && /Download a backup/.test(body), "the PIN opens the stop switches, Deleted and Backup");
await noSideScroll("/owner/settings unlocked");

// A stop switch: stop, see it stopped, start again (in-app confirm box each time).
await page.getByRole("button", { name: "Stop", exact: true }).nth(1).click();
await page.getByRole("button", { name: /Yes, stop/ }).click();
await page.waitForFunction(() => document.body.innerText.includes("Start again"), null, { timeout: 10000 });
check(true, "a stop switch can be stopped");
await page.getByRole("button", { name: "Start again" }).click();
await page.getByRole("button", { name: /Yes, start/ }).click();
await page.waitForFunction(() => !document.body.innerText.includes("Start again"), null, { timeout: 10000 });
check(true, "and started again");

// Backup downloads, with no photos and no passwords in it.
const backup = await page.request.get(`${B}/owner/backup`);
const file = backup.status() === 200 ? await backup.json() : null;
check(!!file && Array.isArray(file.tables?.users) && file.tables.users.length === 1, "backup downloads after the PIN and holds the data");
check(!!file && !("password_hash" in file.tables.users[0]) && !("avatar" in file.tables.users[0]), "backup leaves out passwords and pictures");

// Doors that must stay shut or answer honestly.
const fresh = await browser.newContext();
const out = await fresh.newPage();
for (const path of ["/owner/settings", "/owner/customers", "/owner/backup", "/crew", "/my"]) {
  await out.goto(`${B}${path}`);
  check(/login/.test(out.url()) || (await out.innerText("body")).includes("Enter the owner PIN"), `${path} is closed to someone not signed in`);
}
const status = await out.request.get(`${B}/admin/status.json`);
check(status.status() === 401, "/admin/status.json refuses without a sign-in");
const missing = await out.goto(`${B}/my/no-such-page`);
check(missing.status() === 404 && /That page isn/.test(await out.innerText("body")), "an unknown address shows the designed 404 page");

await browser.close();
console.log(`\n${steps - problems.length} of ${steps} checks passed.`);
if (problems.length) { console.log(problems.map((p) => ` - ${p}`).join("\n")); process.exit(1); }
