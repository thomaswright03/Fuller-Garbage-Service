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

-- Demo payment methods for the pretend crew and knockers (only where none is set).
update users set payout_method = m.method, payout_handle = m.handle
from (values
  ('Marcus Bell','Venmo','@marcus-bell'), ('Priya Shah','Zelle','priya.shah@example.com'), ('Tyler Brooks','Cash App','$tylerbrooks'),
  ('Jasmine Ortiz','Venmo','@jaz-ortiz'), ('Caleb Nguyen','Zelle','(602) 555-0142'), ('Riley Foster','Venmo','@riley-f'),
  ('Omar Haddad','Cash App','$omarh'), ('Lena Park','Venmo','@lenapark'), ('Diego Ramirez','Zelle','diego.r@example.com'),
  ('Hailey Morgan','Venmo','@hailey-m'), ('Noah Bennett','Cash','Cash on pay day'), ('Zoe Carter','Apple Pay','(480) 555-0199'),
  ('Ava','Venmo','@ava-crew'), ('Jake','Zelle','jake@example.com'), ('Hannah Kim','Venmo','@hannahk'), ('Devon Price','Cash App','$devonp'),
  ('Sofia Ruiz','Venmo','@sofia-ruiz'), ('Eli Carter','Zelle','eli.c@example.com'), ('Luis Ortega','Venmo','@luis-o'), ('Maya Torres','PayPal','maya.t@example.com')
) as m(name, method, handle)
where users.name = m.name and users.payout_method is null;

-- Demo knocker pay plans: $10 once per new customer; Grant $10 first month then $10/mo.
update users set knock_first = 10, royalty_monthly = case when name = 'Grant' then 10 else 0 end where role = 'knocker' and knock_first is null;
