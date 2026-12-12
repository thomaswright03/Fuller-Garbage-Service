# Fuller Garbage Service CRM

A phone-first CRM for a trash can curb service: we roll customers' cans to the curb the night before pickup and bring them back up after.

## What it does

- **Knock**: log every door (new client, come back, not interested, nobody home). One tap grabs the GPS spot.
- **Clients**: name, address, garbage day, recycling day, phone, email, payment method, weekly price, number of cans, gate/access notes, payments.
- **Map**: draw service zones by tapping corners on the map, and assign employees to zones. Clients are placed in zones automatically.
- **Route**: tonight's "to the curb" stops and today's "back up" stops, in driving order, with a Google Maps button and check-offs.
- **Team**: employee logins with a commission tab: hourly (clock in/out), per can, or a flat weekly rate per zone.
- **Results**: door-knocking stats (knocks, close rate, leaderboard) and money (weekly revenue, collected, team pay, profit, who hasn't paid).

Owners see everything. Employees see their route (their zones only), can log knocks, and see their own pay.

## Tech

Next.js (App Router) on Vercel, Postgres on Neon, Leaflet + OpenStreetMap for maps, Nominatim for address lookup. Tables are created automatically on first request.

## Environment variables

| Name | What |
|---|---|
| `DATABASE_URL` | Postgres connection string (added by the Neon integration) |
| `AUTH_SECRET` | Long random string that signs login cookies |
| `SETUP_CODE` | Code needed to create the first owner account |
| `APP_TIMEZONE` | Business time zone, default `America/Phoenix` |

## Run locally

```bash
npm install
echo "DATABASE_URL=postgres://localhost/crm
AUTH_SECRET=dev-secret
SETUP_CODE=1234" > .env.local
npm run dev
```
