-- Local demo data for the can crew pages. Re-runnable. Everything is tagged 'demo-crew'.
-- Remove with:  delete from clients where notes='demo-crew'; delete from zones where notes='demo-crew';
--               update users set per_can_rate=0 where username='ava';
begin;
delete from clients where notes = 'demo-crew';
delete from zones where notes = 'demo-crew';

insert into zones (name, color, polygon, flat_rate, notes)
values ('Val Vista (demo)', '#0ea5e9', '[[33.335,-111.765],[33.335,-111.735],[33.365,-111.735],[33.365,-111.765]]', 0, 'demo-crew');

update users set per_can_rate = 1.50 where username = 'ava';
insert into employee_zones (user_id, zone_id)
select u.id, z.id from users u, zones z where u.username = 'ava' and z.notes = 'demo-crew';

-- Days relative to "today" in Arizona, so the runs always have stops.
with d as (select (now() at time zone 'America/Phoenix')::date as t),
names(i, name, street, cans, note, offs, rec) as (values
  (1,'Rivera Family','1412 E Elgin St',2,'Gate code 4417. Bins on the left side.',1,1),
  (2,'Dana Whitfield','1438 E Elgin St',1,null,1,1),
  (3,'The Okafors','1465 E Elgin St',3,'Dog in the yard. Wait for the side gate to latch.',1,1),
  (4,'Marcus Bell','1503 E Kent Ave',2,null,1,3),
  (5,'Priya Nair','1527 E Kent Ave',2,'Bins behind the RV. Squeeze past on the right.',1,1),
  (6,'Hoffman Residence','1544 E Kent Ave',1,null,1,4),
  (7,'Ruth & Al Gomez','1581 E Kent Ave',2,'Put cans back in the garage. Side door is unlocked.',1,1),
  (8,'Kenji Watanabe','1410 E Ray Rd',2,null,0,0),
  (9,'Lopez Family','1436 E Ray Rd',3,'Gate code 2290.',0,0),
  (10,'Sarah Brennan','1462 E Ray Rd',1,null,0,2),
  (11,'Tom Becker','1488 E Ray Rd',2,'Bins go back on the north side of the house.',0,0),
  (12,'The Abernathys','1515 E Saddle Ct',2,null,0,0),
  (13,'Jo Delgado','1540 E Saddle Ct',1,null,0,5),
  (14,'Ivan Petrov','1566 E Saddle Ct',2,null,3,3),
  (15,'Grace Kim','1590 E Saddle Ct',2,'Cul-de-sac: park at the end and walk.',4,4))
insert into clients (name, address, lat, lng, garbage_day, recycling_day, cans, access_notes, notes, status, zone_id, start_date, monthly_price)
select n.name, n.street || ', Gilbert, AZ',
  33.338 + (n.i % 5) * 0.005 + (n.i * 7 % 3) * 0.0012,
  -111.762 + (n.i / 5) * 0.008 + (n.i * 3 % 4) * 0.0011,
  trim(to_char(d.t + n.offs, 'Day')), trim(to_char(d.t + n.rec, 'Day')),
  n.cans, n.note, 'demo-crew', 'active', (select id from zones where notes = 'demo-crew'), d.t - 60, 25
from names n, d;

-- Two weeks of history for Ava's stats (a few skips).
insert into services (client_id, user_id, service_date, kind, cans, status, skip_reason, created_at)
select c.id, (select id from users where username = 'ava'), day, k, c.cans,
  case when random() < 0.07 then 'skipped' else 'done' end,
  null, day + time '18:30' + (random() * interval '90 minutes')
from generate_series(1, 13) g,
  lateral (select (now() at time zone 'America/Phoenix')::date - g as day) dd,
  unnest(array['out','in']) k,
  lateral (select * from clients where notes = 'demo-crew' order by random() limit (4 + (g % 5))) c;
update services set skip_reason = 'Cans not out' where status = 'skipped' and skip_reason is null;
commit;
