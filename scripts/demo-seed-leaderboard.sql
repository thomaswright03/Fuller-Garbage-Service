-- LOCAL DEMO ONLY: extra door knockers and signups so the Leaderboard podium has data.
-- Run against the local crm_demo database. Safe to re-run: it removes its own rows first.
-- Every row it makes is tagged notes = 'demo-leaderboard'. Demo logins use password demo123.
begin;

delete from clients where notes = 'demo-leaderboard';
delete from leads where notes = 'demo-leaderboard';

insert into users (name, username, password_hash, role, royalty_monthly)
select n, u, (select password_hash from users where username = 'grant'), 'knocker', 10
from (values ('Maya Torres','maya'),('Luis Ortega','luis'),('Hannah Kim','hannah'),('Devon Price','devon'),('Sofia Ruiz','sofia'),('Eli Carter','eli')) v(n, u)
where not exists (select 1 from users x where x.username = v.u);

-- Signups per person: today, earlier this week, earlier this month, older.
create temp table plan(u text, d0 int, d1 int, d2 int, d3 int) on commit drop;
insert into plan values
  ('maya',3,6,9,10),('luis',2,7,6,4),('hannah',1,5,8,6),('devon',2,3,4,12),
  ('sofia',0,4,5,3),('eli',1,2,3,2),('grant',1,2,0,0),('jake',0,1,0,0);

create temp table rows on commit drop as
select row_number() over () as n, u, ago from (
  select p.u, 0 as ago from plan p, generate_series(1, p.d0)
  union all select p.u, 1 + (g % 3) from plan p, generate_series(1, p.d1) g
  union all select p.u, 7 + (g % 4) from plan p, generate_series(1, p.d2) g
  union all select p.u, 40 + g * 3 from plan p, generate_series(1, p.d3) g
) x;

with made as (
  insert into clients (name, address, garbage_day, payment_method, weekly_price, monthly_price, start_date, status, ended_on, signed_by, notes, created_at)
  select
    (array['Ava','Ben','Cara','Drew','Ella','Finn','Gia','Hugo','Ivy','Jon','Kara','Leo','Mia','Nate','Opal','Pete'])[1 + r.n % 16] || ' ' ||
    (array['Adams','Baker','Clark','Diaz','Evans','Foster','Garcia','Hayes','Irwin','Jensen','Lopez','Moore'])[1 + (r.n * 7) % 12],
    (1000 + (r.n * 137) % 4000) || ' ' || (array['E Baseline Rd','N Val Vista Dr','E Warner Rd','N Higley Rd','E Elliot Rd','N Greenfield Rd'])[1 + r.n % 6] || ', Gilbert, AZ',
    (array['Monday','Tuesday','Wednesday','Thursday','Friday'])[1 + r.n % 5],
    'Venmo', round(25 * 12 / 52.0, 2), 25,
    ((now() at time zone 'America/Phoenix')::date - r.ago),
    case when r.u in ('maya','devon') and r.ago >= 40 and r.n % 5 = 0 then 'cancelled' else 'active' end,
    case when r.u in ('maya','devon') and r.ago >= 40 and r.n % 5 = 0 then (now() at time zone 'America/Phoenix')::date - 5 end,
    (select id from users where username = r.u), 'demo-leaderboard',
    now() - (r.ago || ' days')::interval
  from rows r
  returning id, name, address, signed_by, created_at
)
insert into leads (address, name, status, notes, knocked_by, client_id, created_at)
select address, name, 'client', 'demo-leaderboard', signed_by, id, created_at - interval '5 minutes' from made;

commit;
