-- LOCAL DEMO ONLY: move the Gilbert door-knocking demo (pins, customers, zones, turf) to Arcadia, Phoenix,
-- around 5240 E Lafayette Blvd (33.4959, -111.9694, US Census geocoder). Re-runnable: only touches Gilbert rows.
-- The demo pins keep their layout; they shift as a block so they land between Camelback and Indian School
-- (about 44th St to 60th St), and get Arcadia street names.
begin;
create temp table arc_streets(i int, name text) on commit drop;
insert into arc_streets values (0,'E Lafayette Blvd'),(1,'E Exeter Blvd'),(2,'E Calle del Norte'),(3,'E Calle Redonda'),
  (4,'E Montecito Ave'),(5,'E Medlock Dr'),(6,'E Glenrosa Ave'),(7,'E Weldon Ave'),(8,'E Earll Dr'),(9,'E Indianola Ave'),(10,'E Pinchot Ave'),(11,'E Turney Ave');

-- Same house, same new address for a lead and its customer: key the new address on the old one.
create temp table arc_map on commit drop as
select old, (4402 + (abs(hashtext(old)) % 1200) * 2)::text || ' ' || (select name from arc_streets where i = abs(hashtext(old || 'st')) % 12) || ', Phoenix, AZ 85018' as new
from (select address as old from leads where address ilike '%Gilbert%' union select address from clients where address ilike '%Gilbert%' and coalesce(notes,'') <> 'demo-crew') a;

update leads l set address = m.new, lat = l.lat + 0.1509, lng = l.lng - 0.2240 from arc_map m where l.address = m.old;
update clients c set address = m.new, lat = c.lat + 0.1509, lng = c.lng - 0.2240 from arc_map m where c.address = m.old;
-- Pins dropped without an address ("Pin at …") move too.
update leads set lat = lat + 0.1509, lng = lng - 0.2240 where lat < 33.4 and lng > -111.8;

-- Zones and turf drawn over Gilbert: shift their outlines the same way.
update zones set polygon = (select jsonb_agg(jsonb_build_array((p->>0)::float + 0.1509, (p->>1)::float - 0.2240)) from jsonb_array_elements(polygon) p)
  where coalesce(notes,'') <> 'demo-crew' and (polygon->0->>0)::float < 33.4;
update turfs set polygon = (select jsonb_agg(jsonb_build_array((p->>0)::float + 0.1509, (p->>1)::float - 0.2240)) from jsonb_array_elements(polygon) p)
  where (polygon->0->>0)::float < 33.4;
update zones set name = 'Arcadia North' where name = 'Val Vista Lakes';
update zones set name = 'Arcadia South' where name = 'Finley Farms';
update turfs set name = 'Arcadia North' where name = 'Val Vista Lakes';
update turfs set name = 'Arcadia South' where name = 'Finley Farms';
commit;
