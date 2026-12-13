-- Local demo data for the can crew pages. Re-runnable. Everything is tagged 'demo-crew'.
-- Remove with:  delete from clients where notes='demo-crew'; delete from zones where notes='demo-crew';
--               update users set per_can_rate=0 where username='ava';
begin;
delete from clients where notes = 'demo-crew';
delete from zones where notes = 'demo-crew';

insert into zones (name, color, polygon, flat_rate, notes)
values ('Lafayette Blvd (demo)', '#0ea5e9', '[[33.4985,-111.9740],[33.4985,-111.9640],[33.4935,-111.9640],[33.4935,-111.9740]]', 0, 'demo-crew');

update users set per_can_rate = 1.50 where username = 'ava';
insert into employee_zones (user_id, zone_id)
select u.id, z.id from users u, zones z where u.username = 'ava' and z.notes = 'demo-crew';

-- One street, lots of customers: 20 houses on E Lafayette Blvd in Arcadia, Phoenix (5000–5400 block, coordinates from the
-- US Census geocoder), all picked up tomorrow, so tonight's "To the curb" run is a single walk down the block.
-- Days are relative to "today" in Arizona.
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
  (20,'Nguyen Family',2,null,3)),
addr(i, address, lat, lng) as (values
  (1,'5002 E Lafayette Blvd, Phoenix, AZ 85018',33.497671,-111.973078),
  (2,'5014 E Lafayette Blvd, Phoenix, AZ 85018',33.497506,-111.972789),
  (3,'5026 E Lafayette Blvd, Phoenix, AZ 85018',33.497305,-111.972435),
  (4,'5038 E Lafayette Blvd, Phoenix, AZ 85018',33.497201,-111.972249),
  (5,'5050 E Lafayette Blvd, Phoenix, AZ 85018',33.497104,-111.972064),
  (6,'5102 E Lafayette Blvd, Phoenix, AZ 85018',33.496529,-111.970917),
  (7,'5114 E Lafayette Blvd, Phoenix, AZ 85018',33.496477,-111.970789),
  (8,'5126 E Lafayette Blvd, Phoenix, AZ 85018',33.496426,-111.970660),
  (9,'5138 E Lafayette Blvd, Phoenix, AZ 85018',33.496374,-111.970532),
  (10,'5150 E Lafayette Blvd, Phoenix, AZ 85018',33.496322,-111.970404),
  (11,'5202 E Lafayette Blvd, Phoenix, AZ 85018',33.496098,-111.969847),
  (12,'5214 E Lafayette Blvd, Phoenix, AZ 85018',33.496046,-111.969719),
  (13,'5226 E Lafayette Blvd, Phoenix, AZ 85018',33.495994,-111.969591),
  (14,'5302 E Lafayette Blvd, Phoenix, AZ 85018',33.495666,-111.968778),
  (15,'5314 E Lafayette Blvd, Phoenix, AZ 85018',33.495529,-111.968438),
  (16,'5326 E Lafayette Blvd, Phoenix, AZ 85018',33.495344,-111.967979),
  (17,'5338 E Lafayette Blvd, Phoenix, AZ 85018',33.495159,-111.967521),
  (18,'5350 E Lafayette Blvd, Phoenix, AZ 85018',33.495023,-111.967182),
  (19,'5402 E Lafayette Blvd, Phoenix, AZ 85018',33.494623,-111.966045),
  (20,'5414 E Lafayette Blvd, Phoenix, AZ 85018',33.494618,-111.965545))
insert into clients (name, address, lat, lng, garbage_day, recycling_day, cans, access_notes, notes, status, zone_id, start_date, monthly_price)
select n.name, a.address, a.lat, a.lng,
  trim(to_char(d.t + 1, 'Day')), trim(to_char(d.t + n.rec, 'Day')),
  n.cans, n.note, 'demo-crew', 'active', (select id from zones where notes = 'demo-crew'), d.t - 60, 25
from names n join addr a on a.i = n.i, d;

-- The zone picks up on that same day (one zone = one pickup day) and is exactly full: 20 / 20.
update zones set pickup_day = trim(to_char((now() at time zone 'America/Phoenix')::date + 1, 'Day')) where notes = 'demo-crew';

-- Two more Lafayette houses signed up after the zone filled: they wait in "Needs a zone".
insert into clients (name, address, lat, lng, garbage_day, recycling_day, cans, notes, status, zone_id, start_date, monthly_price)
select v.name, v.address, v.lat, v.lng, trim(to_char(d.t + 1, 'Day')), trim(to_char(d.t + 1, 'Day')), 2, 'demo-crew', 'active', null, d.t - 1, 25
from (values ('Wes Carlisle', '5062 E Lafayette Blvd, Phoenix, AZ 85018', 33.497006, -111.971869),
             ('Nora Fitzgerald', '5362 E Lafayette Blvd, Phoenix, AZ 85018', 33.494939, -111.966973)) v(name, address, lat, lng),
  (select (now() at time zone 'America/Phoenix')::date as t) d;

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
-- Demo 'where the cans are' photos (simple drawings) on some of the houses.
update clients set cans_photo = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI2NDAiIGhlaWdodD0iNDAwIiB2aWV3Qm94PSIwIDAgNjQwIDQwMCI+CiAgPHJlY3Qgd2lkdGg9IjY0MCIgaGVpZ2h0PSI0MDAiIGZpbGw9IiNiYWU2ZmQiLz4KICA8cmVjdCB4PSIwIiB5PSI2MCIgd2lkdGg9IjY0MCIgaGVpZ2h0PSIyOTAiIGZpbGw9IiNlN2QzYjUiLz4KICA8cmVjdCB4PSI1MjAiIHk9IjExMCIgd2lkdGg9IjgwIiBoZWlnaHQ9IjcwIiBmaWxsPSIjYmZkYmZlIiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iNiIvPgogIDxyZWN0IHg9IjAiIHk9IjMzMCIgd2lkdGg9IjY0MCIgaGVpZ2h0PSI3MCIgZmlsbD0iI2EzYTNhMyIvPjxyZWN0IHg9IjAiIHk9IjMzMCIgd2lkdGg9IjY0MCIgaGVpZ2h0PSI4IiBmaWxsPSIjNzM3MzczIi8+CiAgPGcgZmlsbD0iI2ExNjIwNyI+PHJlY3QgeD0iMTIwIiB5PSIxNTAiIHdpZHRoPSIxNCIgaGVpZ2h0PSIxOTAiLz48cmVjdCB4PSIyNTAiIHk9IjE1MCIgd2lkdGg9IjE0IiBoZWlnaHQ9IjE5MCIvPjxyZWN0IHg9IjE0MCIgeT0iMTY1IiB3aWR0aD0iMTYiIGhlaWdodD0iMTcwIiByeD0iMiIvPjxyZWN0IHg9IjE2MiIgeT0iMTY1IiB3aWR0aD0iMTYiIGhlaWdodD0iMTcwIiByeD0iMiIvPjxyZWN0IHg9IjE4NCIgeT0iMTY1IiB3aWR0aD0iMTYiIGhlaWdodD0iMTcwIiByeD0iMiIvPjxyZWN0IHg9IjIwNiIgeT0iMTY1IiB3aWR0aD0iMTYiIGhlaWdodD0iMTcwIiByeD0iMiIvPjxyZWN0IHg9IjIyOCIgeT0iMTY1IiB3aWR0aD0iMTYiIGhlaWdodD0iMTcwIiByeD0iMiIvPjxyZWN0IHg9IjEzNCIgeT0iMTg1IiB3aWR0aD0iMTE2IiBoZWlnaHQ9IjEwIi8+PHJlY3QgeD0iMTM0IiB5PSIyOTAiIHdpZHRoPSIxMTYiIGhlaWdodD0iMTAiLz48L2c+CiAgCiAgPGcgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMzMwIDIwNSkiPgogICAgPHJlY3QgeD0iMCIgeT0iMCIgd2lkdGg9IjcwIiBoZWlnaHQ9IjEwNSIgcng9IjYiIGZpbGw9IiMxNjY1MzQiLz48cmVjdCB4PSItNCIgeT0iLTEyIiB3aWR0aD0iNzgiIGhlaWdodD0iMTYiIHJ4PSI0IiBmaWxsPSIjMTQ1MzJkIi8+CiAgICA8Y2lyY2xlIGN4PSIxMCIgY3k9IjExMCIgcj0iOCIgZmlsbD0iIzFmMjkzNyIvPjxjaXJjbGUgY3g9IjYwIiBjeT0iMTEwIiByPSI4IiBmaWxsPSIjMWYyOTM3Ii8+CiAgICA8cmVjdCB4PSIyMiIgeT0iMzAiIHdpZHRoPSIyNiIgaGVpZ2h0PSIyNiIgcng9IjMiIGZpbGw9IiNmZmYiIG9wYWNpdHk9Ii44NSIvPjxwYXRoIGQ9Ik0yOCA0M2gxNE0zNSAzNnYxNCIgc3Ryb2tlPSIjMTY2NTM0IiBzdHJva2Utd2lkdGg9IjMiLz4KICA8L2c+CiAgPGcgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoNDIwIDIxNSkiPgogICAgPHJlY3QgeD0iMCIgeT0iMCIgd2lkdGg9IjYyIiBoZWlnaHQ9Ijk1IiByeD0iNiIgZmlsbD0iIzFkNGVkOCIvPjxyZWN0IHg9Ii00IiB5PSItMTIiIHdpZHRoPSI3MCIgaGVpZ2h0PSIxNiIgcng9IjQiIGZpbGw9IiMxZTNhOGEiLz4KICAgIDxjaXJjbGUgY3g9IjkiIGN5PSIxMDAiIHI9IjciIGZpbGw9IiMxZjI5MzciLz48Y2lyY2xlIGN4PSI1MyIgY3k9IjEwMCIgcj0iNyIgZmlsbD0iIzFmMjkzNyIvPgogICAgPHBhdGggZD0iTTE4IDQwbDEzLTE0IDEzIDE0TTMxIDI2djMwIiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iMyIgZmlsbD0ibm9uZSIgb3BhY2l0eT0iLjg1Ii8+CiAgPC9nPgogIDxwYXRoIGQ9Ik0zMDAgMzcwIGwtMjggLTE2IGwwIDEwIGwtNDAgMCBsMCAxMiBsNDAgMCBsMCAxMHoiIGZpbGw9IiNmYWNjMTUiLz4KICA8cmVjdCB4PSIxNiIgeT0iMTYiIHJ4PSIxMiIgd2lkdGg9IjM3NyIgaGVpZ2h0PSI0MCIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjYiLz4KICA8dGV4dCB4PSIzNCIgeT0iNDMiIGZvbnQtZmFtaWx5PSJBcmlhbCwgc2Fucy1zZXJpZiIgZm9udC1zaXplPSIyMCIgZm9udC13ZWlnaHQ9IjcwMCIgZmlsbD0iI2ZmZiI+U2lkZSB5YXJkLCBiZWhpbmQgdGhlIGxlZnQgZ2F0ZTwvdGV4dD4KICA8dGV4dCB4PSI2MjQiIHk9IjM4OCIgdGV4dC1hbmNob3I9ImVuZCIgZm9udC1mYW1pbHk9IkFyaWFsLCBzYW5zLXNlcmlmIiBmb250LXNpemU9IjEyIiBmaWxsPSIjZmZmIiBvcGFjaXR5PSIuOCI+RGVtbyBwaG90bzwvdGV4dD4KPC9zdmc+', cans_photo_at = now() where notes = 'demo-crew' and name in ('Rivera Family', 'The Okafors', 'Lopez Family', 'Ivan Petrov');
update clients set cans_photo = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI2NDAiIGhlaWdodD0iNDAwIiB2aWV3Qm94PSIwIDAgNjQwIDQwMCI+CiAgPHJlY3Qgd2lkdGg9IjY0MCIgaGVpZ2h0PSI0MDAiIGZpbGw9IiNjN2QyZmUiLz4KICA8cmVjdCB4PSIwIiB5PSI2MCIgd2lkdGg9IjY0MCIgaGVpZ2h0PSIyOTAiIGZpbGw9IiNkNmQzZDEiLz4KICA8cmVjdCB4PSI1MjAiIHk9IjExMCIgd2lkdGg9IjgwIiBoZWlnaHQ9IjcwIiBmaWxsPSIjYmZkYmZlIiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iNiIvPgogIDxyZWN0IHg9IjAiIHk9IjMzMCIgd2lkdGg9IjY0MCIgaGVpZ2h0PSI3MCIgZmlsbD0iI2EzYTNhMyIvPjxyZWN0IHg9IjAiIHk9IjMzMCIgd2lkdGg9IjY0MCIgaGVpZ2h0PSI4IiBmaWxsPSIjNzM3MzczIi8+CiAgPHJlY3QgeD0iNjAiIHk9IjExMCIgd2lkdGg9IjIzMCIgaGVpZ2h0PSIyMzAiIGZpbGw9IiNlNWU3ZWIiLz48cmVjdCB4PSI2MCIgeT0iMTMwIiB3aWR0aD0iMjMwIiBoZWlnaHQ9IjQiIGZpbGw9IiNjYmQ1ZTEiLz48cmVjdCB4PSI2MCIgeT0iMTU2IiB3aWR0aD0iMjMwIiBoZWlnaHQ9IjQiIGZpbGw9IiNjYmQ1ZTEiLz48cmVjdCB4PSI2MCIgeT0iMTgyIiB3aWR0aD0iMjMwIiBoZWlnaHQ9IjQiIGZpbGw9IiNjYmQ1ZTEiLz48cmVjdCB4PSI2MCIgeT0iMjA4IiB3aWR0aD0iMjMwIiBoZWlnaHQ9IjQiIGZpbGw9IiNjYmQ1ZTEiLz48cmVjdCB4PSI2MCIgeT0iMjM0IiB3aWR0aD0iMjMwIiBoZWlnaHQ9IjQiIGZpbGw9IiNjYmQ1ZTEiLz48cmVjdCB4PSI2MCIgeT0iMjYwIiB3aWR0aD0iMjMwIiBoZWlnaHQ9IjQiIGZpbGw9IiNjYmQ1ZTEiLz48cmVjdCB4PSI2MCIgeT0iMjg2IiB3aWR0aD0iMjMwIiBoZWlnaHQ9IjQiIGZpbGw9IiNjYmQ1ZTEiLz48cmVjdCB4PSI2MCIgeT0iMzEyIiB3aWR0aD0iMjMwIiBoZWlnaHQ9IjQiIGZpbGw9IiNjYmQ1ZTEiLz48cmVjdCB4PSI2MCIgeT0iMzM4IiB3aWR0aD0iMjMwIiBoZWlnaHQ9IjQiIGZpbGw9IiNjYmQ1ZTEiLz4KICAKICA8ZyB0cmFuc2Zvcm09InRyYW5zbGF0ZSgzMzAgMjA1KSI+CiAgICA8cmVjdCB4PSIwIiB5PSIwIiB3aWR0aD0iNzAiIGhlaWdodD0iMTA1IiByeD0iNiIgZmlsbD0iIzE2NjUzNCIvPjxyZWN0IHg9Ii00IiB5PSItMTIiIHdpZHRoPSI3OCIgaGVpZ2h0PSIxNiIgcng9IjQiIGZpbGw9IiMxNDUzMmQiLz4KICAgIDxjaXJjbGUgY3g9IjEwIiBjeT0iMTEwIiByPSI4IiBmaWxsPSIjMWYyOTM3Ii8+PGNpcmNsZSBjeD0iNjAiIGN5PSIxMTAiIHI9IjgiIGZpbGw9IiMxZjI5MzciLz4KICAgIDxyZWN0IHg9IjIyIiB5PSIzMCIgd2lkdGg9IjI2IiBoZWlnaHQ9IjI2IiByeD0iMyIgZmlsbD0iI2ZmZiIgb3BhY2l0eT0iLjg1Ii8+PHBhdGggZD0iTTI4IDQzaDE0TTM1IDM2djE0IiBzdHJva2U9IiMxNjY1MzQiIHN0cm9rZS13aWR0aD0iMyIvPgogIDwvZz4KICA8ZyB0cmFuc2Zvcm09InRyYW5zbGF0ZSg0MjAgMjE1KSI+CiAgICA8cmVjdCB4PSIwIiB5PSIwIiB3aWR0aD0iNjIiIGhlaWdodD0iOTUiIHJ4PSI2IiBmaWxsPSIjMWQ0ZWQ4Ii8+PHJlY3QgeD0iLTQiIHk9Ii0xMiIgd2lkdGg9IjcwIiBoZWlnaHQ9IjE2IiByeD0iNCIgZmlsbD0iIzFlM2E4YSIvPgogICAgPGNpcmNsZSBjeD0iOSIgY3k9IjEwMCIgcj0iNyIgZmlsbD0iIzFmMjkzNyIvPjxjaXJjbGUgY3g9IjUzIiBjeT0iMTAwIiByPSI3IiBmaWxsPSIjMWYyOTM3Ii8+CiAgICA8cGF0aCBkPSJNMTggNDBsMTMtMTQgMTMgMTRNMzEgMjZ2MzAiIHN0cm9rZT0iI2ZmZiIgc3Ryb2tlLXdpZHRoPSIzIiBmaWxsPSJub25lIiBvcGFjaXR5PSIuODUiLz4KICA8L2c+CiAgPHBhdGggZD0iTTMwMCAzNzAgbC0yOCAtMTYgbDAgMTAgbC00MCAwIGwwIDEyIGw0MCAwIGwwIDEweiIgZmlsbD0iI2ZhY2MxNSIvPgogIDxyZWN0IHg9IjE2IiB5PSIxNiIgcng9IjEyIiB3aWR0aD0iMzExIiBoZWlnaHQ9IjQwIiBmaWxsPSIjMDAwIiBvcGFjaXR5PSIuNiIvPgogIDx0ZXh0IHg9IjM0IiB5PSI0MyIgZm9udC1mYW1pbHk9IkFyaWFsLCBzYW5zLXNlcmlmIiBmb250LXNpemU9IjIwIiBmb250LXdlaWdodD0iNzAwIiBmaWxsPSIjZmZmIj5JbiB0aGUgZ2FyYWdlLCByaWdodCB3YWxsPC90ZXh0PgogIDx0ZXh0IHg9IjYyNCIgeT0iMzg4IiB0ZXh0LWFuY2hvcj0iZW5kIiBmb250LWZhbWlseT0iQXJpYWwsIHNhbnMtc2VyaWYiIGZvbnQtc2l6ZT0iMTIiIGZpbGw9IiNmZmYiIG9wYWNpdHk9Ii44Ij5EZW1vIHBob3RvPC90ZXh0Pgo8L3N2Zz4=', cans_photo_at = now() where notes = 'demo-crew' and name in ('Dana Whitfield', 'Ruth & Al Gomez', 'Tom Becker', 'Bev Tran');
update clients set cans_photo = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI2NDAiIGhlaWdodD0iNDAwIiB2aWV3Qm94PSIwIDAgNjQwIDQwMCI+CiAgPHJlY3Qgd2lkdGg9IjY0MCIgaGVpZ2h0PSI0MDAiIGZpbGw9IiNiYmY3ZDAiLz4KICA8cmVjdCB4PSIwIiB5PSI2MCIgd2lkdGg9IjY0MCIgaGVpZ2h0PSIyOTAiIGZpbGw9IiNlYWRiYzgiLz4KICA8cmVjdCB4PSI1MjAiIHk9IjExMCIgd2lkdGg9IjgwIiBoZWlnaHQ9IjcwIiBmaWxsPSIjYmZkYmZlIiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iNiIvPgogIDxyZWN0IHg9IjAiIHk9IjMzMCIgd2lkdGg9IjY0MCIgaGVpZ2h0PSI3MCIgZmlsbD0iI2EzYTNhMyIvPjxyZWN0IHg9IjAiIHk9IjMzMCIgd2lkdGg9IjY0MCIgaGVpZ2h0PSI4IiBmaWxsPSIjNzM3MzczIi8+CiAgPHJlY3QgeD0iMTMwIiB5PSIyMzAiIHdpZHRoPSIxMjAiIGhlaWdodD0iMTAwIiByeD0iNiIgZmlsbD0iIzljYTNhZiIvPjxjaXJjbGUgY3g9IjE5MCIgY3k9IjI4MCIgcj0iMzYiIGZpbGw9IiM2YjcyODAiLz48cGF0aCBkPSJNMTkwIDI0OHY2NE0xNTggMjgwaDY0TTE2NyAyNTdsNDYgNDZNMjEzIDI1N2wtNDYgNDYiIHN0cm9rZT0iIzRiNTU2MyIgc3Ryb2tlLXdpZHRoPSI0Ii8+CiAgCiAgPGcgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMzMwIDIwNSkiPgogICAgPHJlY3QgeD0iMCIgeT0iMCIgd2lkdGg9IjcwIiBoZWlnaHQ9IjEwNSIgcng9IjYiIGZpbGw9IiMxNjY1MzQiLz48cmVjdCB4PSItNCIgeT0iLTEyIiB3aWR0aD0iNzgiIGhlaWdodD0iMTYiIHJ4PSI0IiBmaWxsPSIjMTQ1MzJkIi8+CiAgICA8Y2lyY2xlIGN4PSIxMCIgY3k9IjExMCIgcj0iOCIgZmlsbD0iIzFmMjkzNyIvPjxjaXJjbGUgY3g9IjYwIiBjeT0iMTEwIiByPSI4IiBmaWxsPSIjMWYyOTM3Ii8+CiAgICA8cmVjdCB4PSIyMiIgeT0iMzAiIHdpZHRoPSIyNiIgaGVpZ2h0PSIyNiIgcng9IjMiIGZpbGw9IiNmZmYiIG9wYWNpdHk9Ii44NSIvPjxwYXRoIGQ9Ik0yOCA0M2gxNE0zNSAzNnYxNCIgc3Ryb2tlPSIjMTY2NTM0IiBzdHJva2Utd2lkdGg9IjMiLz4KICA8L2c+CiAgPGcgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoNDIwIDIxNSkiPgogICAgPHJlY3QgeD0iMCIgeT0iMCIgd2lkdGg9IjYyIiBoZWlnaHQ9Ijk1IiByeD0iNiIgZmlsbD0iIzFkNGVkOCIvPjxyZWN0IHg9Ii00IiB5PSItMTIiIHdpZHRoPSI3MCIgaGVpZ2h0PSIxNiIgcng9IjQiIGZpbGw9IiMxZTNhOGEiLz4KICAgIDxjaXJjbGUgY3g9IjkiIGN5PSIxMDAiIHI9IjciIGZpbGw9IiMxZjI5MzciLz48Y2lyY2xlIGN4PSI1MyIgY3k9IjEwMCIgcj0iNyIgZmlsbD0iIzFmMjkzNyIvPgogICAgPHBhdGggZD0iTTE4IDQwbDEzLTE0IDEzIDE0TTMxIDI2djMwIiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iMyIgZmlsbD0ibm9uZSIgb3BhY2l0eT0iLjg1Ii8+CiAgPC9nPgogIDxwYXRoIGQ9Ik0zMDAgMzcwIGwtMjggLTE2IGwwIDEwIGwtNDAgMCBsMCAxMiBsNDAgMCBsMCAxMHoiIGZpbGw9IiNmYWNjMTUiLz4KICA8cmVjdCB4PSIxNiIgeT0iMTYiIHJ4PSIxMiIgd2lkdGg9IjM3NyIgaGVpZ2h0PSI0MCIgZmlsbD0iIzAwMCIgb3BhY2l0eT0iLjYiLz4KICA8dGV4dCB4PSIzNCIgeT0iNDMiIGZvbnQtZmFtaWx5PSJBcmlhbCwgc2Fucy1zZXJpZiIgZm9udC1zaXplPSIyMCIgZm9udC13ZWlnaHQ9IjcwMCIgZmlsbD0iI2ZmZiI+TmV4dCB0byB0aGUgQUMgdW5pdCwgcmlnaHQgc2lkZTwvdGV4dD4KICA8dGV4dCB4PSI2MjQiIHk9IjM4OCIgdGV4dC1hbmNob3I9ImVuZCIgZm9udC1mYW1pbHk9IkFyaWFsLCBzYW5zLXNlcmlmIiBmb250LXNpemU9IjEyIiBmaWxsPSIjZmZmIiBvcGFjaXR5PSIuOCI+RGVtbyBwaG90bzwvdGV4dD4KPC9zdmc+', cans_photo_at = now() where notes = 'demo-crew' and name in ('Priya Nair', 'Kenji Watanabe', 'Omar Haddad');
commit;
