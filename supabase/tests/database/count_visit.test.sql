-- A visit's counts in one call (plan 54). Run with: npx supabase test db
begin;
select plan(3);

delete from private.page_views;
delete from private.page_views_hourly;
delete from private.road_views;
create or replace function pg_temp.views(p text) returns int language sql as $$
  select coalesce(sum(views), 0)::int from private.page_views where page = p;
$$;

select set_config('request.jwt.claims', '{"role": "anon"}', true);
set local role anon;
select public.count_visit(array['visit_guest', 'visitor_new', 'visit_from_reddit', 'road'], 'abcdef012345');
select public.count_visit(array['map', 'map', 'not_a_page']);
select public.count_visit(array['map', 'map', 'map', 'map', 'map']);
reset role;

select is(
  pg_temp.views('visit_guest') + pg_temp.views('visitor_new') + pg_temp.views('visit_from_reddit') + pg_temp.views('road'),
  4, 'each name in a visit counts once');
select is((select coalesce(sum(views), 0)::int from private.road_views where road_id = 'abcdef012345'), 1, 'the road counts too');
select is(pg_temp.views('map') + pg_temp.views('not_a_page'), 1,
  'repeats count once, unknown names not at all, and more than four names nothing');

select * from finish();
rollback;
