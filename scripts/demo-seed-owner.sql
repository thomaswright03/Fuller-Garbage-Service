-- Owner portal demo data (local crm_demo only). Re-runnable.
-- Remove with the block at the bottom.
delete from problem_reports where note like '%(demo)';
delete from customer_holds where note = 'Out of town (demo)';
delete from payouts where note = 'Venmo (demo)';

update users set equity_pct = 50 where username in ('thomas', 'brock');

-- A vacation hold on one Lafayette Blvd house: today through next week.
insert into customer_holds (client_id, start_date, end_date, note)
select id, current_date, current_date + 7, 'Out of town (demo)' from clients where notes = 'demo-crew' and address like '5126 %' limit 1;

-- Two crew problem reports (one with a photo) and one already resolved.
insert into problem_reports (client_id, user_id, service_date, kind, note, photo)
select c.id, (select id from users where username = 'ava'), current_date, 'Damaged can', 'Lid is cracked on the green trash can (demo)', c.cans_photo
from clients c where c.notes = 'demo-crew' and c.cans_photo is not null order by c.address limit 1;
insert into problem_reports (client_id, user_id, service_date, kind, note)
select c.id, (select id from users where username = 'ava'), current_date, 'HOA warning', 'HOA letter taped to the bin about leaving cans out (demo)'
from clients c where c.notes = 'demo-crew' order by c.address offset 5 limit 1;
insert into problem_reports (client_id, user_id, service_date, kind, note, status, resolution, resolved_by, resolved_at, created_at)
select c.id, (select id from users where username = 'ava'), current_date - 3, 'Overflowing', 'Bags on top of the lid (demo)', 'resolved', 'Texted the customer', (select id from users where username = 'thomas'), now() - interval '2 days', now() - interval '3 days'
from clients c where c.notes = 'demo-crew' order by c.address offset 9 limit 1;

-- A royalty payout already sent to Grant last payout day, and a crew payout to Ava.
insert into payouts (user_id, amount, paid_on, note, kind) select id, 40, date_trunc('month', current_date)::date + 9 - (case when extract(day from current_date) < 10 then interval '1 month' else interval '0' end), 'Venmo (demo)', 'royalty' from users where username = 'grant';
insert into payouts (user_id, amount, paid_on, note, kind) select id, 27, current_date - 2, 'Venmo (demo)', 'pay' from users where username = 'ava';

-- One house signed up 3 days ago, so the crew sees the New customer badge.
update clients set start_date = current_date - 3 where notes = 'demo-crew' and address like '5002 %';

-- Remove:
-- delete from problem_reports where note like '%(demo)'; delete from customer_holds where note = 'Out of town (demo)';
-- delete from payouts where note = 'Venmo (demo)'; update users set equity_pct = null where username in ('thomas','brock');
