-- Pretend can-crew members so Assign crew has people to pick from. Password demo123 (copied from ava).
-- Safe to run again: anyone whose username already exists is skipped.
insert into users (name, username, password_hash, role, pay_type, hourly_rate, per_can_rate)
select v.name, v.username, (select password_hash from users where username = 'ava'), 'employee', v.pay, v.hourly, v.per_can
from (values
  ('Marcus Bell', 'marcus', 'per_zone', 0, 0),
  ('Priya Shah', 'priya', 'per_zone', 0, 0),
  ('Tyler Brooks', 'tyler', 'per_zone', 0, 0),
  ('Jasmine Ortiz', 'jasmine', 'per_zone', 0, 0),
  ('Caleb Nguyen', 'caleb', 'per_can', 0, 0.75),
  ('Riley Foster', 'riley', 'per_can', 0, 0.75),
  ('Omar Haddad', 'omar', 'hourly', 18, 0),
  ('Lena Park', 'lena', 'hourly', 18, 0),
  ('Diego Ramirez', 'diego', 'per_zone', 0, 0),
  ('Hailey Morgan', 'hailey', 'per_zone', 0, 0),
  ('Noah Bennett', 'noah', 'per_can', 0, 0.80),
  ('Zoe Carter', 'zoe', 'per_zone', 0, 0)
) as v(name, username, pay, hourly, per_can)
where not exists (select 1 from users u where u.username = v.username);
