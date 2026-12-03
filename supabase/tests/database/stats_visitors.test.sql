-- The admin's own visits and new and returning visitors (plan 13.17). Run with: npx supabase test db
begin;
select plan(7);

insert into auth.users (id, email) values
  ('5d000000-0000-0000-0000-000000000001', 'sv_admin@example.test'),
  ('5d000000-0000-0000-0000-000000000002', 'sv_member@example.test');
insert into public.profiles (id, username, display_name) values
  ('5d000000-0000-0000-0000-000000000001', 'sv_admin', 'Stats Admin'),
  ('5d000000-0000-0000-0000-000000000002', 'sv_member', 'Stats Member');
insert into private.site_admins (user_id) values ('5d000000-0000-0000-0000-000000000001');
delete from private.page_views;
delete from private.page_views_hourly;

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.views(p text) returns int language sql as $$
  select coalesce(sum(views), 0)::int from private.page_views where page = p;
$$;

-- The admin, signed in, isn't counted.
select pg_temp.act_as('5d000000-0000-0000-0000-000000000001');
select public.count_view('visit_member');
select public.count_view('map');
reset role;
select is(pg_temp.views('visit_member') + pg_temp.views('map'), 0, 'the admin''s visits aren''t counted');

-- A member and a visitor are.
select pg_temp.act_as('5d000000-0000-0000-0000-000000000002');
select public.count_view('visit_member');
select public.count_view('map');
reset role;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
set local role anon;
select public.count_view('visit_guest');
select public.count_view('visitor_new');
select public.count_view('visitor_return');
select public.count_view('visitor_return');
select public.count_view('map');
reset role;
select is(pg_temp.views('map'), 2, 'everyone else''s page views count');
select is(pg_temp.views('visitor_new'), 1, 'new visitors count');
select is(pg_temp.views('visitor_return'), 2, 'returning visitors count');
select is((select coalesce(sum(views), 0)::int from private.page_views_hourly where page = 'visitor_return'), 2,
  'and by the hour');

-- The admin's stats keep visitors out of page views.
select pg_temp.act_as('5d000000-0000-0000-0000-000000000001');
select is((public.admin_stats(7) -> 'traffic' ->> 'views_today')::int, 2, 'page views leave out visits and visitors');
select is((select (b ->> 'returning_visitors')::int from jsonb_array_elements(public.admin_stats(7) -> 'series') b
           order by b ->> 'day' desc limit 1), 2, 'each day carries its returning visitors');

select * from finish();
rollback;
