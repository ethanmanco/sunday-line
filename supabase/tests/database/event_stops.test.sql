-- Stops on a meet's route: regroup points, a second meet spot, food, the finish.
begin;
select plan(11);

insert into auth.users (id, email) values
  ('9a000000-0000-0000-0000-000000000001', 'so@example.test'),
  ('9b000000-0000-0000-0000-000000000002', 'sm@example.test'),
  ('9c000000-0000-0000-0000-000000000003', 'sx@example.test');
insert into public.profiles (id, username, display_name) values
  ('9a000000-0000-0000-0000-000000000001', 's_org', 'Org'),
  ('9b000000-0000-0000-0000-000000000002', 's_mem', 'Mem'),
  ('9c000000-0000-0000-0000-000000000003', 's_out', 'Out');

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;
create or replace function pg_temp.id(key text) returns uuid language sql as $$ select v from ids where k = key $$;

select pg_temp.act_as('9a000000-0000-0000-0000-000000000001');
create temp table made as select public.create_group('Stop Club', null, null, 'private', 'request') as sid;
insert into ids select 'g', g.id from public.groups g join made on g.short_id = made.sid;
with x as (insert into public.spots (kind, name, category, lat, lng) values ('point', 'Diner', 'food', 35.3, -84.1) returning id)
insert into ids select 'mine', id from x;
select pg_temp.act_as('9c000000-0000-0000-0000-000000000003');
with x as (insert into public.spots (kind, name, category, lat, lng) values ('point', 'Outsider lot', 'meetup', 35.2, -84.2) returning id)
insert into ids select 'theirs', id from x;
select set_config('role', 'postgres', true);
insert into public.group_members (group_id, user_id) values (pg_temp.id('g'), '9b000000-0000-0000-0000-000000000002');
grant select on made to authenticated;

-- Three days out; the location (route and stops too) is shared an hour before.
insert into public.events (id, group_id, created_by, title, starts_at, location_release_minutes, announce_on_create)
values ('9f000000-0000-0000-0000-0000000000e1', pg_temp.id('g'), '9a000000-0000-0000-0000-000000000001', 'Skyway day', now() + interval '3 days', 60, false);

select pg_temp.act_as('9a000000-0000-0000-0000-000000000001');
select public.set_event_route('9f000000-0000-0000-0000-0000000000e1', '[
  {"road_id": "bbbbbbbbbbb1", "name": "Cherohala Skyway", "from": [-84.3, 35.3], "to": [-84.0, 35.35], "miles": 18.2},
  {"road_id": "bbbbbbbbbbb2", "name": "Tellico River Road", "from": [-84.1, 35.3], "to": [-84.2, 35.25], "miles": 9.4}
]');

create temp table stops as select jsonb_build_array(
  jsonb_build_object('spot_id', null, 'after_road', 1, 'purpose', 'regroup', 'note', 'Wait for everyone'),
  jsonb_build_object('spot_id', pg_temp.id('mine'), 'after_road', 2, 'purpose', 'food', 'at', (now() + interval '3 days 3 hours')::text)
) as s;
grant select on stops to authenticated;

select pg_temp.act_as('9b000000-0000-0000-0000-000000000002');
select throws_ok($$ select public.set_event_stops('9f000000-0000-0000-0000-0000000000e1', (select s from stops)) $$, '42501', null,
  'members without the events permission cannot set stops');

select pg_temp.act_as('9a000000-0000-0000-0000-000000000001');
select lives_ok($$ select public.set_event_stops('9f000000-0000-0000-0000-0000000000e1', (select s from stops)) $$, 'the organizer sets them');
select is((select string_agg(purpose || ':' || name, ', ' order by position) from public.event_stops),
  'regroup:End of Cherohala Skyway, food:Diner', 'a road-end stop is named for its road; a spot stop copies the spot');
select is((select array[lat, lng] from public.event_stops where position = 1), array[35.35, -84.0]::float8[],
  'a road-end stop sits at the end of that road');
select throws_ok($$ select public.set_event_stops('9f000000-0000-0000-0000-0000000000e1',
  jsonb_build_array(jsonb_build_object('spot_id', pg_temp.id('theirs'), 'after_road', 0, 'purpose', 'meet'))) $$, '42501', null,
  'someone else''s private spot can''t be a stop');
select throws_ok($$ select public.set_event_stops('9f000000-0000-0000-0000-0000000000e1',
  '[{"spot_id": null, "after_road": 5, "purpose": "regroup"}]') $$, '23514', null,
  'a regroup point needs that road on the route');
select is((select count(*)::int from public.event_stops), 2, 'a failed change leaves the stops as they were');

select pg_temp.act_as('9b000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.event_stops), 0, 'members don''t see stops before the location is out');
select pg_temp.act_as('9c000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.event_stops), 0, 'people outside the group never do');

select set_config('role', 'postgres', true);
update public.events set starts_at = now() + interval '30 minutes' where id = '9f000000-0000-0000-0000-0000000000e1';
select pg_temp.act_as('9b000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.event_stops), 2, 'members see them once the location is out');

select pg_temp.act_as('9a000000-0000-0000-0000-000000000001');
select public.set_event_stops('9f000000-0000-0000-0000-0000000000e1', '[]');
select is((select count(*)::int from public.event_stops), 0, 'clearing the stops removes them');

select * from finish();
rollback;
