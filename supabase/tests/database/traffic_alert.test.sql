-- The admin hears when the site is busy (plan 166). Run with: npx supabase test db
begin;
select plan(17);

insert into auth.users (id, email) values
  ('f1660000-0000-0000-0000-000000000001', 'boss166@example.test'),
  ('f1660000-0000-0000-0000-000000000002', 'ann166@example.test');
insert into public.profiles (id, username, display_name) values
  ('f1660000-0000-0000-0000-000000000001', 'boss166', 'Boss'),
  ('f1660000-0000-0000-0000-000000000002', 'ann166', 'Ann');
delete from private.site_admins;
insert into private.site_admins (user_id) values ('f1660000-0000-0000-0000-000000000001');
delete from private.page_views_hourly;
delete from private.traffic_alerts;

-- 8 PM in Chicago on a winter day is 2 AM UTC.
create or replace function pg_temp.visits(h timestamp, n integer, p text default 'visit_guest') returns void language sql as $$
  insert into private.page_views_hourly (hour, page, views) values (h, p, n)
  on conflict (hour, page) do update set views = excluded.views;
$$;
create or replace function pg_temp.look(t timestamptz) returns integer language plpgsql as $$
begin
  perform private.tell_admin_traffic(t);
  return (select count(*)::int from public.notifications where kind = 'admin_traffic');
end;
$$;

select is(pg_temp.look('2027-02-02 02:10+00'), 0, 'an empty hour says nothing');
select pg_temp.visits('2027-02-01 20:00', 29);
select pg_temp.visits('2027-02-01 20:00', 500, 'map');
select is(pg_temp.look('2027-02-02 02:15+00'), 0, '29 visits is not busy, however many pages they open');
select pg_temp.visits('2027-02-01 20:00', 20);
select pg_temp.visits('2027-02-01 20:00', 15, 'visit_member');
select pg_temp.visits('2027-02-01 20:00', 9, 'visit_from_reddit');
select pg_temp.visits('2027-02-01 20:00', 22, 'visit_from_direct');
select is(pg_temp.look('2027-02-02 02:20+00'), 1, '35 is, members and guests together');
select is((select detail from public.notifications where kind = 'admin_traffic'),
  '{"count": 35, "usual": 0, "since": "8 PM", "from": "reddit", "from_visits": 9}'::jsonb, 'with how many, since when, the usual, and the place that sent the most');
select is((select user_id from public.notifications where kind = 'admin_traffic'), 'f1660000-0000-0000-0000-000000000001'::uuid, 'only the admin hears');

select pg_temp.visits('2027-02-01 20:00', 40);
select is(pg_temp.look('2027-02-02 02:25+00'), 1, 'five minutes later it stays quiet');
delete from public.notifications where kind = 'admin_traffic';
select is(pg_temp.look('2027-02-02 02:30+00'), 0, 'even with the alert cleared');
select pg_temp.visits('2027-02-01 21:00', 4, 'visit_from_google');
select pg_temp.visits('2027-02-01 21:00', 69);
select is(pg_temp.look('2027-02-02 03:30+00'), 0, 'and through the next busy hour');
select pg_temp.visits('2027-02-01 21:00', 70);
select is(pg_temp.look('2027-02-02 03:35+00'), 1, 'until it is twice as busy');
select is((select detail ->> 'from' from public.notifications where kind = 'admin_traffic'), null, 'no place named for a handful');
select pg_temp.visits('2027-02-02 16:00', 31);
select is(pg_temp.look('2027-02-02 22:05+00'), 2, 'the next day it speaks up again');

-- A busier site has a higher bar: 20 an hour all week makes 60 the line.
delete from private.page_views_hourly;
delete from private.traffic_alerts;
insert into private.page_views_hourly (hour, page, views)
  select h, 'visit_guest', 20 from generate_series('2027-02-24 12:00'::timestamp, '2027-03-03 11:00'::timestamp, interval '1 hour') h;
select pg_temp.visits('2027-03-03 12:00', 59);
select is(pg_temp.look('2027-03-03 18:30+00'), 2, 'under three times a usual hour is not news');
select pg_temp.visits('2027-03-03 12:00', 60);
select is(pg_temp.look('2027-03-03 18:35+00'), 3, 'three times is');
select is((select detail ->> 'usual' from public.notifications where kind = 'admin_traffic' and detail ->> 'count' = '60'), '20', 'and it says what is usual');

-- The job is set, and nobody can reach it through the API.
select is((select schedule from cron.job where jobname = 'sunday-line-traffic-alert'), '*/5 * * * *', 'it looks every five minutes');
select ok(not has_function_privilege('anon', 'private.tell_admin_traffic(timestamptz)', 'execute'), 'signed-out visitors cannot run it');
select ok(not has_function_privilege('authenticated', 'private.tell_admin_traffic(timestamptz)', 'execute'), 'members cannot run it');

select * from finish();
rollback;
