-- Sunday Line faces skip blocks, either way (plan 13.21).
begin;
select plan(5);
delete from public.sunday_line_going;

insert into auth.users (id, email) values
  ('13a00000-0000-0000-0000-000000000001', 'slb1@example.test'),
  ('13b00000-0000-0000-0000-000000000002', 'slb2@example.test'),
  ('13c00000-0000-0000-0000-000000000003', 'slb3@example.test');
insert into public.profiles (id, username, display_name, is_private) values
  ('13a00000-0000-0000-0000-000000000001', 'slb_blocker', 'Blocker', false),
  ('13b00000-0000-0000-0000-000000000002', 'slb_blocked', 'Blocked', false),
  ('13c00000-0000-0000-0000-000000000003', 'slb_other', 'Other', false);
insert into public.blocks (blocker_id, blocked_id) values
  ('13a00000-0000-0000-0000-000000000001', '13b00000-0000-0000-0000-000000000002');

create temp table d as select (current_date + ((7 - extract(dow from current_date)::int) % 7))::date as sun;
grant select on d to authenticated, anon;
insert into public.sunday_line_going (sunday, area, user_id)
  select sun, '32_-94', u from d, unnest(array[
    '13a00000-0000-0000-0000-000000000001',
    '13b00000-0000-0000-0000-000000000002',
    '13c00000-0000-0000-0000-000000000003']::uuid[]) u;

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.faces() returns text[] language sql as $$
  select array_agg(username order by username) from public.sunday_line_people((select sun from d), '32_-94');
$$;

select pg_temp.act_as('13b00000-0000-0000-0000-000000000002');
select is(pg_temp.faces(), array['slb_blocked', 'slb_other'], 'someone who blocked you is not shown to you');
select is((select max(going) from public.sunday_line_people((select sun from d), '32_-94')), 3, 'but still counted');

select pg_temp.act_as('13a00000-0000-0000-0000-000000000001');
select is(pg_temp.faces(), array['slb_blocker', 'slb_other'], 'someone you blocked is not shown to you');

select pg_temp.act_as('13c00000-0000-0000-0000-000000000003');
select is(pg_temp.faces(), array['slb_blocked', 'slb_blocker', 'slb_other'], 'others still see both');

select set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
-- Signed-out visitors get the count only (plan 19).
select is(cardinality(array_remove(pg_temp.faces(), null)), 0, 'visitors see no faces');

select * from finish();
rollback;
