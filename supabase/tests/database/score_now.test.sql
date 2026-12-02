-- Asking for a score starts the scoring job at once (plan 13.8). Run with: npx supabase test db
begin;
select plan(5);

insert into auth.users (id, email) values ('5c000000-0000-0000-0000-000000000001', 'sn@example.test');
insert into public.profiles (id, username, display_name, created_at)
values ('5c000000-0000-0000-0000-000000000001', 'sn_owner', 'Owner', now() - interval '30 days');
-- Keep the test off the network.
update private.app_settings set value = 'https://example.test/dispatch' where key = 'score_dispatch_url';

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.sent() returns int language sql as $$
  select count(*)::int from net.http_request_queue where url = 'https://example.test/dispatch';
$$;
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;

select pg_temp.act_as('5c000000-0000-0000-0000-000000000001');
with x as (insert into public.spots (kind, name, lat, lng, line) values ('road', 'Road A', 32.4, -93.8, '_p~iF~ps|U_ulLnnqC') returning id)
insert into ids select 'a', id from x;
with x as (insert into public.spots (kind, name, lat, lng, line) values ('road', 'Road B', 32.5, -93.7, '_p~iF~ps|U_ulLnnqC') returning id)
insert into ids select 'b', id from x;

-- Without a token, asking still works and nothing is sent: the schedule picks it up.
select public.request_road_score((select v from ids where k = 'a'));
reset role;
select is(pg_temp.sent(), 0, 'no token, no call to GitHub');

select vault.create_secret('test-token', 'github_dispatch_token');
select pg_temp.act_as('5c000000-0000-0000-0000-000000000001');
select public.request_road_score((select v from ids where k = 'b'));
reset role;
select is(pg_temp.sent(), 1, 'with the token, asking starts the job');
select is((select headers->>'Authorization' from net.http_request_queue where url = 'https://example.test/dispatch'),
  'Bearer test-token', 'it uses the token from the Vault');

-- The job putting a request back after a failed try doesn't start another run.
update public.road_scores set status = 'scoring', started_at = now(), attempts = 1 where spot_id = (select v from ids where k = 'b');
update public.road_scores set status = 'queued' where spot_id = (select v from ids where k = 'b');
select is(pg_temp.sent(), 1, 'a retry waits for the schedule');

-- Asking again after a failure is a new ask.
update public.road_scores set status = 'failed' where spot_id = (select v from ids where k = 'b');
select pg_temp.act_as('5c000000-0000-0000-0000-000000000001');
select public.request_road_score((select v from ids where k = 'b'));
reset role;
select is(pg_temp.sent(), 2, 'asking again starts the job again');

select * from finish();
rollback;
