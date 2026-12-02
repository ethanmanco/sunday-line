-- A note on each vehicle (plan 13.9). Run with: npx supabase test db
begin;
select plan(4);

insert into auth.users (id, email) values
  ('5d000000-0000-0000-0000-000000000001', 'vn_a@example.test'),
  ('5d000000-0000-0000-0000-000000000002', 'vn_b@example.test');
insert into public.profiles (id, username, display_name) values
  ('5d000000-0000-0000-0000-000000000001', 'vn_a', 'Vee A'),
  ('5d000000-0000-0000-0000-000000000002', 'vn_b', 'Vee B');

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

select pg_temp.act_as('5d000000-0000-0000-0000-000000000001');
select lives_ok($$ insert into public.vehicles (model, note) values ('Miata', 'Coilovers, stock everything else.') $$,
  'an owner adds a note with a vehicle');
select throws_ok($$ update public.vehicles set note = repeat('x', 281) $$, '23514', null, 'notes stay short');
select pg_temp.act_as('5d000000-0000-0000-0000-000000000002');
update public.vehicles set note = 'Changed by someone else';
reset role;
select is((select note from public.vehicles where model = 'Miata'), 'Coilovers, stock everything else.',
  'nobody else can change it');
select pg_temp.act_as('5d000000-0000-0000-0000-000000000002');
select is((select note from public.vehicles where model = 'Miata'), 'Coilovers, stock everything else.',
  'others see it on a public garage');

select * from finish();
rollback;
