-- Where visits come from, and state pages (plan 18.1). Run with: npx supabase test db
begin;
select plan(9);

insert into auth.users (id, email) values
  ('5e000000-0000-0000-0000-000000000001', 'vs_admin@example.test'),
  ('5e000000-0000-0000-0000-000000000002', 'vs_member@example.test');
insert into public.profiles (id, username, display_name) values
  ('5e000000-0000-0000-0000-000000000001', 'vs_admin', 'Sources Admin'),
  ('5e000000-0000-0000-0000-000000000002', 'vs_member', 'Sources Member');
insert into private.site_admins (user_id) values ('5e000000-0000-0000-0000-000000000001');
delete from private.page_views;
delete from private.page_views_hourly;

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.views(p text) returns int language sql as $$
  select coalesce(sum(views), 0)::int from private.page_views where page = p;
$$;

-- Visitors send one word for where they came from.
select set_config('request.jwt.claims', '{"role": "anon"}', true);
set local role anon;
select public.count_view('visit_guest');
select public.count_view('visit_from_google');
select public.count_view('visit_from_google');
select public.count_view('visit_from_reddit');
select public.count_view('visit_from_https://example.org/a-secret-page');
select public.count_view('visit_from_');
select public.count_view('state');
select public.count_view('map');
reset role;
select is(pg_temp.views('visit_from_google'), 2, 'a known source counts');
select is(pg_temp.views('visit_from_reddit'), 1, 'each source on its own');
select is((select count(*)::int from private.page_views where page like 'visit\_from\_%'), 2,
  'anything not on the list is dropped, so no address is ever kept');
select is(pg_temp.views('state'), 1, 'state pages count on their own');
select is((select coalesce(sum(views), 0)::int from private.page_views_hourly where page = 'visit_from_google'), 2,
  'and by the hour');

-- Sources aren't page views or visits in the admin's stats.
select pg_temp.act_as('5e000000-0000-0000-0000-000000000001');
select is((public.admin_stats(7) -> 'traffic' ->> 'views_today')::int, 2, 'page views leave out where visits came from');
select is((public.admin_stats(7) -> 'traffic' ->> 'visits_today')::int, 1, 'and visits are counted once');
select is(
  public.admin_visit_sources((now() at time zone 'America/Chicago')::date - 6, (now() at time zone 'America/Chicago')::date) -> 'sources',
  '[{"source": "google", "visits": 2}, {"source": "reddit", "visits": 1}]'::jsonb,
  'the admin sees visits by source, most first');
reset role;

-- No one else does.
select pg_temp.act_as('5e000000-0000-0000-0000-000000000002');
select throws_ok($$ select public.admin_visit_sources(current_date - 6, current_date) $$, '42501', null,
  'members can''t see where visits came from');
reset role;

select * from finish();
rollback;
