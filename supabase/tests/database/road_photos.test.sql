-- Road photos (plan 13.13). Run with: npx supabase test db
begin;
select plan(9);

insert into auth.users (id, email) values
  ('5e000000-0000-0000-0000-000000000001', 'rp_pub@example.test'),
  ('5e000000-0000-0000-0000-000000000002', 'rp_priv@example.test'),
  ('5e000000-0000-0000-0000-000000000003', 'rp_other@example.test');
insert into public.profiles (id, username, display_name, is_private) values
  ('5e000000-0000-0000-0000-000000000001', 'rp_pub', 'Pub Person', false),
  ('5e000000-0000-0000-0000-000000000002', 'rp_priv', 'Priv Person', true),
  ('5e000000-0000-0000-0000-000000000003', 'rp_other', 'Other Person', false);

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

select pg_temp.act_as('5e000000-0000-0000-0000-000000000001');
select lives_ok($$ insert into public.road_photos (road_id, path, caption) values
  ('abcdef123456', '5e000000-0000-0000-0000-000000000001/road-11111111-1111-1111-1111-111111111111.webp', 'Fall colors') $$,
  'a member adds a photo of a road');
select throws_ok($$ insert into public.road_photos (road_id, path) values
  ('abcdef123456', '5e000000-0000-0000-0000-000000000003/road-22222222-2222-2222-2222-222222222222.webp') $$,
  '23514', null, 'only into their own folder');
select pg_temp.act_as('5e000000-0000-0000-0000-000000000002');
insert into public.road_photos (road_id, path) values
  ('abcdef123456', '5e000000-0000-0000-0000-000000000002/road-33333333-3333-3333-3333-333333333333.jpg');

-- A visitor sees both, the private member without a name.
reset role;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
set local role anon;
select is((select count(*)::int from public.road_photos('abcdef123456')), 2, 'everyone sees a road''s photos');
select is((select array_agg(username order by username nulls last) from public.road_photos('abcdef123456')),
  array['rp_pub', null], 'a private member is not named');
select throws_ok($$ select count(*) from public.road_photos $$, '42501', null, 'the table itself is not readable');
reset role;

-- Others can't remove a photo.
select pg_temp.act_as('5e000000-0000-0000-0000-000000000003');
delete from public.road_photos;
reset role;
select is((select count(*)::int from public.road_photos), 2, 'nobody else can remove a photo');

-- Blocks hide both ways.
insert into public.blocks (blocker_id, blocked_id) values ('5e000000-0000-0000-0000-000000000003', '5e000000-0000-0000-0000-000000000001');
select pg_temp.act_as('5e000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.road_photos('abcdef123456')), 1, 'a blocked member''s photos are hidden');

-- Six of one road at most.
select pg_temp.act_as('5e000000-0000-0000-0000-000000000001');
insert into public.road_photos (road_id, path)
select 'abcdef123456', '5e000000-0000-0000-0000-000000000001/road-' || gen_random_uuid() || '.webp' from generate_series(1, 5);
select throws_ok($$ insert into public.road_photos (road_id, path) values
  ('abcdef123456', '5e000000-0000-0000-0000-000000000001/road-44444444-4444-4444-4444-444444444444.webp') $$,
  '23514', null, 'six photos of one road at most');
select lives_ok($$ delete from public.road_photos where caption = 'Fall colors' $$, 'the photographer removes their own');

select * from finish();
rollback;
