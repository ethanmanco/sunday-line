-- The admin hears when members add things, as counts only (plan 91). Run with: npx supabase test db
begin;
select plan(12);

insert into auth.users (id, email) values
  ('5b000000-0000-0000-0000-000000000001', 'boss91@example.test'),
  ('5b000000-0000-0000-0000-000000000002', 'ann91@example.test'),
  ('5b000000-0000-0000-0000-000000000003', 'ben91@example.test');
insert into public.profiles (id, username, display_name) values ('5b000000-0000-0000-0000-000000000001', 'boss91', 'Boss');
delete from private.site_admins;
insert into private.site_admins (user_id) values ('5b000000-0000-0000-0000-000000000001');

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.told(what text) returns public.notifications language sql as $$
  select n from public.notifications n
  where user_id = '5b000000-0000-0000-0000-000000000001' and kind = 'admin_activity' and detail ->> 'what' = what
  order by read_at nulls first limit 1;
$$;

insert into public.profiles (id, username, display_name) values ('5b000000-0000-0000-0000-000000000002', 'ann91', 'Ann');
select is((pg_temp.told('member')).detail ->> 'count', '1', 'a new member tells the admin');
select is((pg_temp.told('member')).detail ->> 'total', (select count(*)::text from public.profiles), 'with how many there are in all');
insert into public.profiles (id, username, display_name) values ('5b000000-0000-0000-0000-000000000003', 'ben91', 'Ben');
select is((pg_temp.told('member')).detail ->> 'count', '2', 'another one counts up');
select is((select count(*)::int from public.notifications where kind = 'admin_activity'), 1, 'on the same line');

select pg_temp.act_as('5b000000-0000-0000-0000-000000000002');
insert into public.vehicles (make, model) values ('Datsun', '240Z');
reset role;
select is((pg_temp.told('vehicle')).detail ->> 'count', '1', 'a car tells the admin');
select ok((pg_temp.told('vehicle')).actor_id is null and (pg_temp.told('vehicle')).title is null
  and (pg_temp.told('vehicle')).detail::text !~* 'ann|datsun|240z', 'without saying whose or what');
select is((select count(*)::int from public.notifications where kind = 'admin_activity'
  and user_id <> '5b000000-0000-0000-0000-000000000001'), 0, 'only the admin is told');

-- Read: the next one starts a new line.
select pg_temp.act_as('5b000000-0000-0000-0000-000000000001');
select public.mark_notifications_read();
reset role;
select pg_temp.act_as('5b000000-0000-0000-0000-000000000003');
insert into public.vehicles (make, model) values ('Mazda', 'MX-5');
reset role;
select is((pg_temp.told('vehicle')).detail ->> 'count', '1', 'after reading, counting starts again');
select is((pg_temp.told('vehicle')).detail ->> 'total', (select count(*)::text from public.vehicles), 'and the total keeps going');

-- The admin's own don't count as news.
select pg_temp.act_as('5b000000-0000-0000-0000-000000000001');
insert into public.vehicles (make, model) values ('Honda', 'S2000');
reset role;
select is((pg_temp.told('vehicle')).detail ->> 'count', '1', 'the admin isn''t told about their own');

-- Trouble telling the admin never stops a member.
alter table public.notifications add constraint broken check (kind <> 'admin_activity') not valid;
select pg_temp.act_as('5b000000-0000-0000-0000-000000000002');
select lives_ok($$ insert into public.vehicles (make, model) values ('Lotus', 'Elise') $$, 'a member can still save when telling the admin fails');
reset role;
select is((select count(*)::int from public.vehicles where model = 'Elise'), 1, 'and it is saved');

select * from finish();
rollback;
