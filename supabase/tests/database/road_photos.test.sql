-- Road photos (plan 13.13, files moved out of member folders in 13.15). Run with: npx supabase test db
begin;
select plan(11);

insert into auth.users (id, email) values
  ('5e000000-0000-0000-0000-000000000001', 'rp_pub@example.test'),
  ('5e000000-0000-0000-0000-000000000002', 'rp_priv@example.test'),
  ('5e000000-0000-0000-0000-000000000003', 'rp_other@example.test');
insert into public.profiles (id, username, display_name, is_private) values
  ('5e000000-0000-0000-0000-000000000001', 'rp_pub', 'Pub Person', false),
  ('5e000000-0000-0000-0000-000000000002', 'rp_priv', 'Priv Person', true),
  ('5e000000-0000-0000-0000-000000000003', 'rp_other', 'Other Person', false);

-- Uploaded files, as the storage service records them.
create or replace function pg_temp.file(owner uuid, n int) returns text language sql as $$
  insert into storage.objects (bucket_id, name, owner_id)
  values ('road-photos', 'road/' || lpad(n::text, 8, '0') || '-1111-1111-1111-111111111111.webp', owner::text)
  returning name;
$$;
create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create temp table f (k text primary key, v text);
grant all on f to authenticated;
insert into f values
  ('pub', pg_temp.file('5e000000-0000-0000-0000-000000000001', 1)),
  ('priv', pg_temp.file('5e000000-0000-0000-0000-000000000002', 2)),
  ('other', pg_temp.file('5e000000-0000-0000-0000-000000000003', 3));
insert into f select 'pub' || g, pg_temp.file('5e000000-0000-0000-0000-000000000001', 10 + g) from generate_series(1, 6) g;
-- An old-style file in the member's own folder (the upload rules no longer allow one).
insert into storage.objects (bucket_id, name, owner_id) values
  ('road-photos', '5e000000-0000-0000-0000-000000000001/road-11111111-1111-1111-1111-111111111111.webp', '5e000000-0000-0000-0000-000000000001');

select pg_temp.act_as('5e000000-0000-0000-0000-000000000001');
select lives_ok($$ insert into public.road_photos (road_id, path, caption) values
  ('abcdef123456', (select v from f where k = 'pub'), 'Fall colors') $$,
  'a member adds a photo they uploaded');
select throws_ok($$ insert into public.road_photos (road_id, path) values ('abcdef123456', (select v from f where k = 'other')) $$,
  '42501', null, 'not someone else''s file');
select throws_ok($$ insert into public.road_photos (road_id, path) values
  ('abcdef123456', '5e000000-0000-0000-0000-000000000001/road-11111111-1111-1111-1111-111111111111.webp') $$,
  '23514', null, 'files no longer sit in a member''s own folder');
select pg_temp.act_as('5e000000-0000-0000-0000-000000000002');
insert into public.road_photos (road_id, path) values ('abcdef123456', (select v from f where k = 'priv'));

-- A visitor sees both, and nothing in them points to the private member.
reset role;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
set local role anon;
select is((select count(*)::int from public.road_photos('abcdef123456')), 2, 'everyone sees a road''s photos');
select is((select array_agg(username order by username nulls last) from public.road_photos('abcdef123456')),
  array['rp_pub', null], 'a private member is not named');
select is((select count(*)::int from public.road_photos('abcdef123456')
           where path like '%5e000000-0000-0000-0000-00000000000%'), 0, 'no photo address holds a member''s account');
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
insert into public.road_photos (road_id, path) select 'abcdef123456', v from f where k in ('pub1', 'pub2', 'pub3', 'pub4', 'pub5');
select throws_ok($$ insert into public.road_photos (road_id, path) values ('abcdef123456', (select v from f where k = 'pub6')) $$,
  '23514', null, 'six photos of one road at most');
select lives_ok($$ delete from public.road_photos where caption = 'Fall colors' $$, 'the photographer removes their own');

select * from finish();
rollback;
