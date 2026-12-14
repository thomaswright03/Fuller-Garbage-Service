# The Garbage Service

A phone-first app for a trash can curb service in Arcadia, Phoenix. The crew rolls customers' cans to the curb the night before pickup and brings them back up after. Customers pay $30 a month (the price is a setting).

Live at https://brocks-garbage-crm.vercel.app

## The four front doors

| Who | Sign in at | What they do |
|---|---|---|
| Door knockers | `/login` | Log every door, sign customers up, see their own pay |
| Can crew | `/crew/login` | Open tonight's run, check off each house with a photo, report problems |
| Owners | `/owner/login` | Zones, crew cover, pins map, payments, payouts, employees, settings |
| Customers | `/my/login` | See their service, pay by card, turn autopay on or off |

Someone with both jobs has two linked profiles with the same username and password. Signing in on the wrong page still takes them to the right place.

There is also a status page at `/admin` (see "Status page" below).

## How it is built

- Next.js (App Router) on Vercel. Postgres on Neon. No ORM: `postgres.js` with plain SQL.
- Leaflet with OpenStreetMap tiles for maps, Nominatim for address lookup.
- Stripe for card payments and autopay (plain REST, no SDK). Resend for email. Twilio for the one sign-up text.
- Tables are created and updated on the first request after a deploy (`src/lib/db.ts`). There is no separate migration step.

Where things live:

| Path | What |
|---|---|
| `src/app/(app)/` | Staff pages for all three staff portals |
| `src/app/my/` | Customer portal |
| `src/app/admin/` | Status page and its sign-in |
| `src/app/actions/` | Every staff action, one file per area: account, customers, crew, knocking, zones, people, money, settings. `index.ts` re-exports them all |
| `src/lib/stripe.ts` | Card payments, autopay, Stripe messages |
| `src/lib/payouts.ts`, `src/lib/pay.ts` | Pay rules and paydays (10th, 20th, last day of the month) |
| `src/lib/switches.ts`, `src/lib/failures.ts` | Stop switches and the list of things that failed |
| `src/lib/health.ts` | The live checks behind the status page |
| `src/lib/pin.ts` | The owner PIN |
| `src/proxy.ts` | Decides which portal a request belongs to |
| `tests/` | Automated tests |

## Settings (environment variables)

Set these in Vercel, under the project's Settings, Environment Variables. Redeploy after changing one. Never put real values in this repository or in chat.

| Name | Needed? | What it is |
|---|---|---|
| `DATABASE_URL` | Yes | Postgres connection string. Added by the Neon integration. |
| `AUTH_SECRET` | Yes | A long random string that signs every sign-in cookie. Changing it signs everyone out. |
| `SETUP_CODE` | First run only | The code needed to create the first owner account. |
| `APP_TIMEZONE` | No | Business time zone. Defaults to `America/Phoenix`. |
| `PIN` | Yes | The 4-digit owner PIN. Needed to edit customer or employee details, record payments and payouts, use the stop switches, see the failures list and open `/admin`. With no PIN, edits are not locked and the stop switches and `/admin` cannot be opened at all. |
| `APP_URL` | No | The address customers open, used in links in emails and texts. Defaults to the Vercel production address. |
| `RESEND_API_KEY` | For email | Resend API key. Email stays off without it. |
| `EMAIL_FROM` | For email | The From line, like `The Garbage Service <garbageservice@yourdomain.org>`. The domain must be verified in Resend. |
| `STRIPE_SECRET_KEY` | For cards | Stripe secret key. Card payments stay off without it. A key starting `sk_live` charges real cards. |
| `STRIPE_WEBHOOK_SECRET` | For cards | Signing secret of the Stripe webhook that points at `/api/stripe/webhook`. Without it autopay charges are not recorded. |
| `TWILIO_ACCOUNT_SID` | For the text | Twilio account ID. |
| `TWILIO_AUTH_TOKEN` | For the text | Twilio auth token. |
| `TWILIO_FROM_NUMBER` | For the text | The A2P number to send from, like `+16025550123`, or a Messaging Service ID starting `MG`. |
| `ADMIN_STATUS_TOKEN` | No | A random string of 16 or more characters. A monitoring tool can read `/admin/status.json` by sending it as `Authorization: Bearer <token>`. Read-only. |

The Stripe webhook should send these events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.deleted`, `charge.refunded`.

## Owner controls

All of these are in the owner portal under Settings, and all of them need the owner PIN.

**Stop switches.** Three switches: card payments, customer emails, the sign-up text. Tapping Stop works on the very next request, with no deploy. Stopping card payments blocks new checkouts and new autopay, and pauses every autopay that is already running in Stripe. Starting again resumes them. A month that comes due while payments are stopped is not charged later.

**Needs a look.** Every Stripe message that could not be handled, every email or text that did not send, and every customer who paid with autopay ticked but has no autopay running. Payment problems also email every owner who has an email on their profile, at most once every 30 minutes. Email and text failures email the owners once three pile up in an hour. Owners can also be texted ("Text owners too", off by default), which still works when email is down. A number on Settings in the menu shows how many failures are waiting.

**Autopay when a customer leaves.** Cancelling or deleting a customer cancels their Stripe subscription. If Stripe refuses, a cancel still goes through and the failure is listed, and a delete is blocked until autopay is really off. An owner can also turn one customer's autopay off from the customer's page.

**Latest Update.** What changed in the most recent round of work. Edit `src/lib/latestUpdate.ts` with every round of changes.

## Status page

`/admin` shows whether each part of the service is working right now, in three groups: Important, Key and Basic. Each row is a live check made when the page loads. The checks only read: they send nothing and charge nobody.

It has its own sign-in at `/admin/login`, separate from every portal. Signing in takes the admin username, the password and the owner PIN, every time. The first visit creates the one admin account the same way, so only the PIN holder can make it. Five wrong PINs lock the page for 15 minutes.

The same data is at `/admin/status.json` for a signed-in admin, or for a monitor that sends the `ADMIN_STATUS_TOKEN`.

"Latest backup" always shows Unknown, because the app cannot see Neon's backups. Check them in Neon.

## Run it on your own computer

You need Node 22 and a local Postgres. Never point a local copy at the live `DATABASE_URL`: it would write to real data.

```bash
npm ci
createdb crm_dev
cat > .env.local <<'ENV'
DATABASE_URL=postgres://localhost:5432/crm_dev
AUTH_SECRET=any-long-random-string
SETUP_CODE=1234
APP_TIMEZONE=America/Phoenix
ENV
npm run dev
```

Open http://localhost:3000/login and create the first owner with the setup code. The `scripts/demo-seed*.sql` files add pretend people and customers to a local database. Never run them against the live one.

Leave the Stripe, Resend and Twilio settings out locally and nothing real can be charged or sent.

## Checks

```bash
npm run typecheck   # TypeScript
npm run lint        # ESLint, must be clean
TEST_DATABASE_URL=postgres://localhost:5432/crm_test npm test   # needs an empty throwaway database
npm run build
```

The tests refuse to run against any database that is not on your own machine. They cover the payday and pay rules, crew pay per zone run, autopay dates, Stripe message handling (including the same message arriving twice), door sign-ups, the crew's done tap, payments by hand, autopay when a customer cancels, the stop switches, the failures list, one-time links, the owner PIN and the status page.

GitHub runs all of these, plus a check that every sign-in page answers, on every pull request and every push to `main` (`.github/workflows/ci.yml`).

## Deploying

Production follows `main`. Every push to `main` builds and goes live on Vercel in about a minute. Other branches do not deploy (`vercel.json`). There is no staging copy, and previews would share the live database, which is why they are turned off.

So: open a pull request, wait for the checks to go green, merge.

## If a deploy breaks something

1. If it is charging or messaging customers wrongly, use the stop switches first (owner Settings).
2. Roll back: in Vercel, open the project, Deployments, find the last good one, and choose "Instant Rollback" (or "Promote to Production"). That takes seconds and needs no code change.
3. Then fix forward: revert the bad commit on `main`, or push the fix. Vercel stops auto-deploying after a rollback until you promote a new deployment.

Database changes only ever add tables and columns, so an older version of the code keeps working after a rollback.

## Backups and restoring

The database is on Neon, which keeps a history of changes and can restore to an earlier moment (how far back depends on the plan). To restore: in the Neon console, open the project, Branches, and use Restore on the main branch, or make a new branch from an earlier time and point `DATABASE_URL` at it.

A restore has not been practised on this project yet. Do one on a Neon branch before relying on it.

Deleting a customer or an employee removes the row for good. Cancel or deactivate instead when in doubt: both keep the history.

## Known limits

- Crew photos are stored in the database as small images. This is fine at today's size and should move to file storage as the customer count grows.
- Money is stored as decimal dollars, not whole cents.
- There are no scheduled jobs. Paydays are worked out when an owner opens Payouts.
- Card payments, email and texts were tested against made-up answers in the automated tests, and by hand on the live site, not against the real services in CI.

## Deleting and backups

- Deleting a customer hides them (`clients.deleted_at`) and ends their service; their details stay until an owner uses "Erase for good" on their page (owner PIN). Customers, Status: Deleted lists them.
- A deleted payment, payout or cost is copied into `deleted_items` first. Owner Settings, Deleted box: "Put back" restores the row exactly, "Erase" wipes it.
- Crew photos of a stop are deleted 24 hours after they were taken; a cancelled customer's photos go a day after the cancel (`src/lib/photos.ts`).
- Owner Settings, Backup box: `/owner/backup` downloads every table as one JSON file, without photos (owner PIN).

## Browser walk

`npm run e2e` (after `npm run build`, with `DATABASE_URL` on a local throwaway database) starts the app, creates the first owner through the setup form and walks the owner screens in a real browser: sign-in, every main page at phone width, the PIN lock, a stop switch, the backup download and the closed doors. CI runs it on every change. It empties the database it is pointed at, and refuses anything that isn't on localhost.

## Database limits (Neon)

The status page tracks the database against Neon's free plan: storage (measured directly), and compute hours and data sent this month (read from Neon when `NEON_API_KEY` and `NEON_PROJECT_ID` are set in Vercel). Rows warn from 70% of a limit, or when the month's pace would pass it. On a paid plan set `NEON_PLAN=paid` and the rows only report the numbers.
