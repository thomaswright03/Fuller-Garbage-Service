-- Local demo data for the can crew pages. Re-runnable. Everything is tagged 'demo-crew'.
-- Remove with:  delete from clients where notes='demo-crew'; delete from zones where notes='demo-crew';
--               update users set per_can_rate=0 where username='ava';
begin;
delete from clients where notes = 'demo-crew';
delete from zones where notes = 'demo-crew';

insert into zones (name, color, polygon, flat_rate, notes)
values ('Century Ave (demo)', '#0ea5e9', '[[33.3485,-111.764],[33.3485,-111.757],[33.35,-111.757],[33.35,-111.764]]', 0, 'demo-crew');

update users set per_can_rate = 1.50 where username = 'ava';
insert into employee_zones (user_id, zone_id)
select u.id, z.id from users u, zones z where u.username = 'ava' and z.notes = 'demo-crew';

-- One street, lots of customers: 20 houses on E Century Ave (between Elliot Rd and Gilbert High), all picked up tomorrow, so
-- tonight's "To the curb" run is a single walk down the block. Odd numbers on the north
-- side, even on the south. Days are relative to "today" in Arizona.
with d as (select (now() at time zone 'America/Phoenix')::date as t),
names(i, name, cans, note, rec) as (values
  (1,'Rivera Family',2,'Gate code 4417. Bins on the left side.',1),
  (2,'Dana Whitfield',1,null,1),
  (3,'The Okafors',3,'Dog in the yard. Wait for the side gate to latch.',1),
  (4,'Marcus Bell',2,null,3),
  (5,'Priya Nair',2,'Bins behind the RV. Squeeze past on the right.',1),
  (6,'Hoffman Residence',1,null,1),
  (7,'Ruth & Al Gomez',2,'Cans go back in the garage. Side door is unlocked.',1),
  (8,'Kenji Watanabe',2,null,3),
  (9,'Lopez Family',3,'Gate code 2290.',1),
  (10,'Sarah Brennan',1,null,1),
  (11,'Tom Becker',2,null,3),
  (12,'The Abernathys',2,null,1),
  (13,'Jo Delgado',1,null,1),
  (14,'Ivan Petrov',2,'Bins are around the north side of the house.',3),
  (15,'Grace Kim',2,null,1),
  (16,'Omar Haddad',2,null,1),
  (17,'The Lindqvists',3,null,3),
  (18,'Bev Tran',1,'Elderly. Please roll cans all the way to the porch.',1),
  (19,'Chris Mahoney',2,null,1),
  (20,'Nguyen Family',2,null,3))
insert into clients (name, address, lat, lng, garbage_day, recycling_day, cans, access_notes, notes, status, zone_id, start_date, monthly_price)
select n.name,
  (1500 + ((n.i + 1) / 2) * 12 + (n.i % 2)) || ' E Century Ave, Gilbert, AZ',
  33.34956 + case when n.i % 2 = 1 then 0.00012 else -0.00012 end,
  -111.76370 + ((n.i + 1) / 2) * 0.00055,
  trim(to_char(d.t + 1, 'Day')), trim(to_char(d.t + n.rec, 'Day')),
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
