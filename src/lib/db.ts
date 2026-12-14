import postgres from "postgres";

const url =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.STORAGE_DATABASE_URL ||
  process.env.STORAGE_POSTGRES_URL ||
  process.env.STORAGE_URL;

declare global {
  var __sql: ReturnType<typeof postgres> | undefined;
  var __migrated: Promise<void> | undefined;
}

function makeSql() {
  if (!url) throw new Error("DATABASE_URL is not set. Connect a Neon database to the Vercel project.");
  const local = /localhost|127\.0\.0\.1/.test(url);
  return postgres(url, {
    ssl: local ? false : "require",
    max: 5,
    idle_timeout: 20,
    prepare: false,
    types: {
      // return numerics as JS numbers
      numeric: { to: 1700, from: [1700], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
    },
  });
}

function rawSql() {
  if (!globalThis.__sql) globalThis.__sql = makeSql();
  return globalThis.__sql;
}

const SCHEMA = `
create table if not exists users (
  id serial primary key,
  name text not null,
  username text not null unique,
  password_hash text not null,
  role text not null default 'employee',
  phone text,
  active boolean not null default true,
  pay_type text not null default 'per_can',
  hourly_rate numeric not null default 0,
  per_can_rate numeric not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists zones (
  id serial primary key,
  name text not null,
  color text not null default '#16a34a',
  polygon jsonb not null default '[]',
  flat_rate numeric not null default 0,
  notes text,
  created_at timestamptz not null default now()
);
create table if not exists employee_zones (
  user_id int not null references users(id) on delete cascade,
  zone_id int not null references zones(id) on delete cascade,
  flat_rate numeric,
  primary key (user_id, zone_id)
);
create table if not exists clients (
  id serial primary key,
  name text not null,
  address text not null,
  lat double precision,
  lng double precision,
  garbage_day text,
  recycling_day text,
  phone text,
  email text,
  payment_method text,
  weekly_price numeric not null default 0,
  cans int not null default 1,
  access_notes text,
  notes text,
  start_date date default current_date,
  status text not null default 'active',
  zone_id int references zones(id) on delete set null,
  lead_id int,
  created_at timestamptz not null default now()
);
create table if not exists leads (
  id serial primary key,
  address text not null,
  lat double precision,
  lng double precision,
  name text,
  phone text,
  email text,
  status text not null,
  follow_up_date date,
  notes text,
  knocked_by int references users(id) on delete set null,
  client_id int references clients(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists services (
  id serial primary key,
  client_id int not null references clients(id) on delete cascade,
  user_id int references users(id) on delete set null,
  service_date date not null,
  kind text not null,
  cans int not null default 1,
  created_at timestamptz not null default now(),
  unique (client_id, service_date, kind)
);
create table if not exists time_entries (
  id serial primary key,
  user_id int not null references users(id) on delete cascade,
  start_at timestamptz not null default now(),
  end_at timestamptz,
  note text
);
create table if not exists payments (
  id serial primary key,
  client_id int references clients(id) on delete set null,
  amount numeric not null,
  paid_on date not null default current_date,
  method text,
  note text,
  created_at timestamptz not null default now()
);
create table if not exists payouts (
  id serial primary key,
  user_id int references users(id) on delete set null,
  amount numeric not null,
  paid_on date not null default current_date,
  note text,
  created_at timestamptz not null default now()
);
-- Door knocking section (2026-12-13)
alter table users add column if not exists knock_goal int not null default 30;
alter table users add column if not exists royalty_monthly numeric not null default 0;
alter table users add column if not exists payout_method text;
alter table users add column if not exists payout_handle text;
alter table users add column if not exists avatar text;
alter table users add column if not exists nickname text;
alter table users add column if not exists use_nickname boolean not null default false;
create unique index if not exists users_nickname_unique on users (lower(nickname)) where nickname is not null;
create table if not exists pin_deletions (id serial primary key, user_id int references users(id) on delete cascade, lead_id int, deleted_at timestamptz not null default now());
alter table clients add column if not exists signed_by int references users(id) on delete set null;
alter table clients add column if not exists ended_on date;
alter table leads add column if not exists owner_id int references users(id) on delete set null;
alter table payouts add column if not exists kind text not null default 'pay';
-- Monthly pricing + payment handles (2026-12-13)
alter table clients add column if not exists monthly_price numeric;
alter table clients add column if not exists payment_handle text;
create table if not exists turfs (
  id serial primary key,
  name text not null,
  color text not null default '#2563eb',
  polygon jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create table if not exists knocker_turfs (
  user_id int not null references users(id) on delete cascade,
  turf_id int not null references turfs(id) on delete cascade,
  primary key (user_id, turf_id)
);
create table if not exists settings (
  key text primary key,
  value text not null
);
-- Can crew: skips, photo proof, who/when, per-day stop reassignment (2026-12-13)
alter table services add column if not exists status text not null default 'done';
alter table services add column if not exists skip_reason text;
alter table services add column if not exists note text;
alter table services add column if not exists photo text;
alter table clients add column if not exists cans_photo text;
alter table clients add column if not exists cans_photo_at timestamptz;
-- Owner portal (2026-12-13)
alter table zones add column if not exists pickup_day text;
alter table zones add column if not exists lines jsonb;
alter table users add column if not exists equity_pct numeric;
create table if not exists customer_holds (
  id serial primary key,
  client_id int not null references clients(id) on delete cascade,
  start_date date not null,
  end_date date not null,
  note text,
  created_by int references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists holiday_shifts (
  week_start date primary key,
  note text,
  created_by int references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists route_positions (
  client_id int primary key references clients(id) on delete cascade,
  position int not null
);
create table if not exists problem_reports (
  id serial primary key,
  client_id int references clients(id) on delete cascade,
  user_id int references users(id) on delete set null,
  service_date date,
  kind text not null,
  note text,
  photo text,
  status text not null default 'open',
  resolution text,
  resolved_by int references users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists stop_assignments (
  client_id int not null references clients(id) on delete cascade,
  service_date date not null,
  kind text not null,
  user_id int not null references users(id) on delete cascade,
  assigned_by int references users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (client_id, service_date, kind)
);
alter table users add column if not exists email text;
alter table users add column if not exists hired_on date;
-- Door knocker pay plan: knock_first for each new customer (their first month), royalty_monthly for each later
-- month they stay. Null knock_first = the older plan (royalty_monthly every month, first month included).
alter table users add column if not exists knock_first numeric;
create table if not exists invites (
  id serial primary key,
  token text not null unique,
  role text not null,
  name text,
  phone text,
  email text,
  pay_type text not null default 'none',
  hourly_rate numeric not null default 0,
  per_can_rate numeric not null default 0,
  royalty_monthly numeric not null default 0,
  knock_first numeric not null default 0,
  zone_ids int[] not null default '{}',
  turf_ids int[] not null default '{}',
  note text,
  created_by int references users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz,
  revoked_at timestamptz,
  user_id int references users(id) on delete set null
);
alter table invites add column if not exists equity_pct numeric;
update clients c set signed_by = l.knocked_by from leads l where c.signed_by is null and l.client_id = c.id and l.knocked_by is not null;
update leads set owner_id = knocked_by where owner_id is null and status = 'come_back' and knocked_by is not null;
-- (An old line here reset every customer to $25 on each start; removed 2026-12-14 when the price became $30.)
-- Business expenses the owners enter by hand (gas, bags, flyers...) (2026-12-14)
create table if not exists expenses (
  id serial primary key,
  name text not null,
  amount numeric not null,
  spent_on date not null default current_date,
  category text,
  note text,
  created_by int references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists expenses_spent_on on expenses (spent_on);
-- One person, two jobs (2026-12-14): a door knocker profile and a can crew profile can share a username and
-- password, one profile per login page. twin_id links the two; changes to the login are copied to both.
alter table users add column if not exists twin_id int references users(id) on delete set null;
-- First and last name are kept apart; name stays the full name shown everywhere. People from before this
-- have what they typed as their first name and an empty last name.
alter table clients add column if not exists welcome_resends int not null default 0;
alter table users add column if not exists first_name text;
alter table users add column if not exists last_name text not null default '';
update users set first_name = name where first_name is null;
alter table users drop constraint if exists users_username_key;
create unique index if not exists users_username_side on users (username, (role = 'employee'));
-- Payments by month, payouts by pay period (2026-12-14)
alter table payments add column if not exists for_month text;
update payments set for_month = to_char(paid_on, 'YYYY-MM') where for_month is null;
create index if not exists payments_month on payments (for_month, client_id);
alter table payouts add column if not exists period_from date;
alter table payouts add column if not exists earned numeric;
-- Price went from $25 to $30 a month on 2026-12-14: move the saved setting once.
update settings set value = '30' where key = 'monthly_price' and value = '25' and not exists (select 1 from settings where key = 'price_30_applied');
insert into settings (key, value) values ('price_30_applied', '1') on conflict (key) do nothing;
-- Customers signed up while the old reset was still running were saved at $25: move them to $30 once.
update clients set monthly_price = 30 where monthly_price = 25 and not exists (select 1 from settings where key = 'clients_30_applied');
insert into settings (key, value) values ('clients_30_applied', '1') on conflict (key) do nothing;
update payouts set period_from = substring(note from '\\(period:(\\d{4}-\\d{2}-\\d{2})\\)')::date where period_from is null and note ~ '\\(period:\\d{4}-\\d{2}-\\d{2}\\)';
-- Customer portal (2026-12-14): each customer signs in with the email or phone on their customers row.
create table if not exists customer_accounts (
  client_id int primary key references clients(id) on delete cascade,
  password_hash text not null,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);
-- One-time links: 'welcome' (set a password after sign-up) and 'reset' (forgot password). Only the hash is kept.
create table if not exists customer_tokens (
  id serial primary key,
  client_id int not null references clients(id) on delete cascade,
  token_hash text not null unique,
  kind text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index if not exists customer_tokens_client on customer_tokens (client_id, created_at);
-- One update email per stop per day, even if the crew undoes and redoes it.
create table if not exists customer_notices (
  client_id int not null references clients(id) on delete cascade,
  service_date date not null,
  kind text not null,
  status text not null,
  sent_at timestamptz not null default now(),
  primary key (client_id, service_date, kind, status)
);
alter table clients add column if not exists notify_email boolean not null default true;
alter table clients add column if not exists stripe_customer_id text;
alter table clients add column if not exists stripe_subscription_id text;
alter table clients add column if not exists stripe_mode text;
alter table clients add column if not exists welcome_sent_at timestamptz;
alter table services add column if not exists photo_at timestamptz;
update services set photo_at = created_at where photo is not null and photo_at is null;
-- Stripe charge behind a payment (payment intent or invoice id), so the same charge is never recorded twice.
alter table payments add column if not exists stripe_ref text;
create unique index if not exists payments_stripe_ref on payments (stripe_ref) where stripe_ref is not null;
-- Things that failed on their own (a Stripe message, an email, a text): owners see them in Settings (2026-12-14).
create table if not exists failures (
  id serial primary key,
  kind text not null,
  client_id int references clients(id) on delete set null,
  what text not null,
  error text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists failures_open on failures (created_at) where resolved_at is null;
-- The status page (/admin) has its own sign-in, apart from owners, crew and door knockers.
create table if not exists admin_users (
  id serial primary key,
  username text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);
-- Delete hides, it doesn't wipe (2026-12-14): a deleted customer keeps their details until an owner erases them.
alter table clients add column if not exists deleted_at timestamptz;
alter table clients add column if not exists deleted_was text;
-- A "Customer" pin whose customer was deleted or erased is not a sign-up any more: it goes back to "Interested",
-- so the leaderboard and sign-up counts don't keep counting it. (The 10 minutes leaves a sign-up in progress alone.)
update leads l set status = 'interested'
  where l.status = 'client' and l.created_at < now() - interval '10 minutes'
    and not exists (select 1 from clients c where (c.id = l.client_id or c.lead_id = l.id) and c.deleted_at is null);
-- Deleted payments, payouts and costs: a full copy of the row, so it can be put back.
create table if not exists deleted_items (
  id serial primary key,
  kind text not null,
  label text not null,
  data jsonb not null,
  deleted_by text,
  deleted_at timestamptz not null default now()
);
`;

export async function db() {
  const sql = rawSql();
  if (!globalThis.__migrated) {
    // Lock so two cold starts don't create the same tables at once.
    globalThis.__migrated = sql
      .begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(727274)`;
        await tx.unsafe(SCHEMA);
      })
      .then(() => undefined).catch((e) => {
      globalThis.__migrated = undefined;
      throw e;
    });
  }
  await globalThis.__migrated;
  return sql;
}
