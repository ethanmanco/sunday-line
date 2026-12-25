-- Rep and driver's road status for roads people add (plan 130).
begin;
select plan(27);

insert into auth.users (id, email) values
  ('6a000000-0000-0000-0000-000000000001', 'ar_owner@example.test'),
  ('6b000000-0000-0000-0000-000000000002', 'ar_new@example.test'),
  ('6e000000-0000-0000-0000-000000000005', 'ar_admin@example.test');
insert into public.profiles (id, username, display_name, created_at) values
  ('6a000000-0000-0000-0000-000000000001', 'ar_owner', 'Owner', now() - interval '30 days'),
  ('6b000000-0000-0000-0000-000000000002', 'ar_new', 'New', now() - interval '1 day'),
  ('6e000000-0000-0000-0000-000000000005', 'ar_admin', 'Admin', now() - interval '30 days');
insert into private.site_admins (user_id) values ('6e000000-0000-0000-0000-000000000005');

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create temp table ids (k text primary key, v uuid);
grant all on ids to anon, authenticated, service_role;
create or replace function pg_temp.id(key text) returns uuid language sql as $$ select v from ids where k = key $$;
create or replace function pg_temp.rep(uid uuid) returns int language sql as $$ select points from public.rep_summary(uid) $$;
create or replace function pg_temp.score(key text, why text) returns void language sql as $$
  update public.road_scores set status = 'scoring' where spot_id = pg_temp.id(key);
  update public.road_scores set status = 'done', scores = '{"overall": 44}', details = jsonb_build_object('not_drivers', why::jsonb)
  where spot_id = pg_temp.id(key);
$$;

select pg_temp.act_as('6a000000-0000-0000-0000-000000000001');
with x as (insert into public.spots (kind, name, lat, lng, line) values ('road', 'River road', 32.4, -93.8, '_p~iF~ps|U_ulLnnqC_mqNvxq`@') returning id)
insert into ids select 'river', id from x;
with x as (insert into public.spots (kind, name, lat, lng, line, road_id, road_region, start_frac, end_frac)
  values ('road', 'Known road', 32.4, -93.8, '_p~iF~ps|U_ulLnnqC_mqNvxq`@', 'abcabcabcabc', 'us', 0, 1) returning id)
insert into ids select 'known', id from x;

-- ---- A clean road goes on the map at once, but earns nothing until the admin's yes ----
select is(public.submit_spot_public(pg_temp.id('river'))::text, 'approved', 'a clean road goes straight on the map');
select is(public.submit_spot_public(pg_temp.id('known'))::text, 'approved', 'so does part of a scored road');
reset role;
select is(pg_temp.rep('6a000000-0000-0000-0000-000000000001'), 0, 'neither earns rep yet');
select is((select count(*)::int from public.notifications where user_id = '6e000000-0000-0000-0000-000000000005' and kind = 'admin_spot_review'), 1,
  'the admin hears about the new road, not the one already scored');

select pg_temp.act_as('6a000000-0000-0000-0000-000000000001');
select throws_ok($$ select public.review_spot(pg_temp.id('river'), true, '') $$, '42501', null, 'members cannot confirm their own road');
select throws_ok($$ update public.spots set reviewed_at = now() where id = pg_temp.id('river') $$, '42501', null, 'or mark it reviewed');
select throws_ok($$ select private.credit_added_road(pg_temp.id('river')) $$, '42501', null, 'or pay themselves');

select pg_temp.act_as('6e000000-0000-0000-0000-000000000005');
select public.review_spot(pg_temp.id('river'), true, '');
select public.review_spot(pg_temp.id('known'), true, '');
reset role;
select is(pg_temp.rep('6a000000-0000-0000-0000-000000000001'), 10, 'the yes pays 10, and a road already scored pays nothing');
select is((select status::text from public.road_scores where spot_id = pg_temp.id('river')), 'queued', 'a road with no score gets scored');
select is((select count(*)::int from public.road_scores where spot_id = pg_temp.id('known')), 0, 'one on a scored road doesn''t');
select is((select (detail ->> 'points')::int from public.notifications
           where user_id = '6a000000-0000-0000-0000-000000000001' and kind = 'spot_reviewed'), 10, 'they hear about the rep');

-- ---- The score makes it a driver's road ----
select pg_temp.score('river', '[]');
select is(pg_temp.rep('6a000000-0000-0000-0000-000000000001'), 20, 'a driver''s road pays 10 more');
select is((select count(*)::int from public.notifications
           where user_id = '6a000000-0000-0000-0000-000000000001' and kind = 'spot_reviewed' and detail ->> 'drivers' = 'true'), 1, 'and they hear that too');
select results_eq($$ select confirmed, dismissed, trusted, added, drivers from public.rep_summary('6a000000-0000-0000-0000-000000000001') $$,
  $$ values (0, 0, false, 1, 1) $$, 'added roads are counted apart from road checks');
select is(private.rep_today('6a000000-0000-0000-0000-000000000001'), 0, 'and don''t use up the daily limit for checks');
select pg_temp.score('river', '[]');
select is(pg_temp.rep('6a000000-0000-0000-0000-000000000001'), 20, 'scoring it again pays nothing more');

-- ---- An edit needs a new yes ----
select pg_temp.act_as('6a000000-0000-0000-0000-000000000001');
update public.spots set name = 'River road, new name' where id = pg_temp.id('river');
reset role;
select is((select drivers from public.rep_summary('6a000000-0000-0000-0000-000000000001')), 0, 'an edited road waits for the admin again');
select is((select count(*)::int from public.notifications where user_id = '6e000000-0000-0000-0000-000000000005' and kind = 'admin_spot_review'), 2,
  'who hears about the edit');
select pg_temp.act_as('6e000000-0000-0000-0000-000000000005');
select public.review_spot(pg_temp.id('river'), true, '');
reset role;
select is(pg_temp.rep('6a000000-0000-0000-0000-000000000001'), 20, 'confirming it again pays nothing more');
select is((select drivers from public.rep_summary('6a000000-0000-0000-0000-000000000001')), 1, 'and it''s a driver''s road again');

-- ---- A road with something against it ----
select pg_temp.score('river', '["rough pavement"]');
select is((select drivers from public.rep_summary('6a000000-0000-0000-0000-000000000001')), 0, 'rough pavement keeps it off the driver''s list');

-- ---- Off the map ----
select pg_temp.act_as('6e000000-0000-0000-0000-000000000005');
select public.review_spot(pg_temp.id('river'), false, '');
reset role;
select is(pg_temp.rep('6a000000-0000-0000-0000-000000000001'), 0, 'taking it off the map takes the rep back');

-- ---- Waiting for review, then a yes, then deleted ----
select pg_temp.act_as('6b000000-0000-0000-0000-000000000002');
with x as (insert into public.spots (kind, name, lat, lng, line) values ('road', 'New road', 33.4, -92.8, '_p~iF~ps|U_ulLnnqC') returning id)
insert into ids select 'new', id from x;
select is(public.submit_spot_public(pg_temp.id('new'))::text, 'pending', 'a brand-new account''s road waits');
select pg_temp.act_as('6e000000-0000-0000-0000-000000000005');
select public.review_spot(pg_temp.id('new'), true, '');
reset role;
select is(pg_temp.rep('6b000000-0000-0000-0000-000000000002'), 10, 'and pays once approved');
select is((select count(*)::int from public.notifications where user_id = '6b000000-0000-0000-0000-000000000002' and kind = 'spot_reviewed'), 1, 'with one notification');
select pg_temp.act_as('6b000000-0000-0000-0000-000000000002');
delete from public.spots where id = pg_temp.id('new');
reset role;
select is(pg_temp.rep('6b000000-0000-0000-0000-000000000002'), 0, 'deleting the road takes the rep back');
select is((select count(*)::int from public.rep_events where kind like 'added%'), 0, 'and nothing is left behind');

select * from finish();
rollback;
