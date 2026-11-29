-- Who's in for this Sunday's line (plan 12.0).
begin;
select plan(10);
delete from public.sunday_line_going;

insert into auth.users (id, email) values
  ('12a00000-0000-0000-0000-000000000001', 'sl1@example.test'),
  ('12b00000-0000-0000-0000-000000000002', 'sl2@example.test'),
  ('12c00000-0000-0000-0000-000000000003', 'sl3@example.test');
insert into public.profiles (id, username, display_name, is_private) values
  ('12a00000-0000-0000-0000-000000000001', 'sl_one', 'One', false),
  ('12b00000-0000-0000-0000-000000000002', 'sl_two', 'Two', false),
  ('12c00000-0000-0000-0000-000000000003', 'sl_hid', 'Hidden', true);

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create temp table d as select (current_date + ((7 - extract(dow from current_date)::int) % 7))::date as sun;
grant select on d to authenticated, anon;

select pg_temp.act_as('12a00000-0000-0000-0000-000000000001');
select lives_ok($$ insert into public.sunday_line_going (sunday, area) select sun, '32_-94' from d $$, 'a member says they are in');
select throws_ok($$ insert into public.sunday_line_going (sunday, area) select sun + 1, '32_-94' from d $$, '23514', null, 'only Sundays');
select throws_ok($$ insert into public.sunday_line_going (sunday, area) select sun + 21, '32_-94' from d $$, '42501', null, 'not weeks ahead');
select throws_ok($$ insert into public.sunday_line_going (sunday, area, user_id) select sun, '32_-94', '12b00000-0000-0000-0000-000000000002' from d $$, '42501', null, 'not for someone else');

select pg_temp.act_as('12b00000-0000-0000-0000-000000000002');
insert into public.sunday_line_going (sunday, area) select sun, '32_-94' from d;
select pg_temp.act_as('12c00000-0000-0000-0000-000000000003');
insert into public.sunday_line_going (sunday, area) select sun, '32_-94' from d;

select is((select count(*)::int from public.sunday_line_going), 1, 'members see only their own rows');

select pg_temp.act_as('12a00000-0000-0000-0000-000000000001');
select is((select max(going) from public.sunday_line_people((select sun from d), '32_-94')), 3, 'everyone in is counted');
select is((select bool_or(me) from public.sunday_line_people((select sun from d), '32_-94')), true, 'it knows you are in');
select is((select array_agg(username order by username) from public.sunday_line_people((select sun from d), '32_-94')),
  array['sl_one', 'sl_two'], 'a private profile is counted but not shown');

select set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select max(going) from public.sunday_line_people((select sun from d), '32_-94')), 3, 'visitors see the count');
select is((select count(*)::int from public.sunday_line_people((select sun from d), '20_-100')), 1, 'an empty area still answers with a count of 0');

select * from finish();
rollback;
