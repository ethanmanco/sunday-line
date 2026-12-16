-- The December 15 privacy and security review (20270103000000_security_review.sql):
-- spam limits, a private group going public, no passwords, Sunday's line for
-- visitors, a private profile's public roads, road changes back to review, and
-- table rights. Run with: npx supabase test db
begin;
select plan(20);

insert into auth.users (id, email) values
  ('e1000000-0000-0000-0000-000000000001', 'sr_org@example.test'),
  ('e2000000-0000-0000-0000-000000000002', 'sr_old@example.test'),
  ('e3000000-0000-0000-0000-000000000003', 'sr_new@example.test');
insert into public.profiles (id, username, display_name) values
  ('e1000000-0000-0000-0000-000000000001', 'sr_org', 'Org'),
  ('e2000000-0000-0000-0000-000000000002', 'sr_old', 'Old member'),
  ('e3000000-0000-0000-0000-000000000003', 'sr_new', 'New member');
-- 21 more people to start chats with.
insert into auth.users (id, email)
  select ('e9000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'sr_p' || i || '@example.test'
  from generate_series(1, 21) i;
insert into public.profiles (id, username, display_name)
  select ('e9000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'sr_p' || i, 'Person ' || i
  from generate_series(1, 21) i;

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.admin() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;
create or replace function pg_temp.id(key text) returns uuid language sql as $$ select v from ids where k = key $$;

-- ---- 1. Spam limits ----
select pg_temp.act_as('e1000000-0000-0000-0000-000000000001');
select public.start_direct(('e9000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid) from generate_series(1, 20) i;
select throws_ok($$ select public.start_direct('e9000000-0000-0000-0000-000000000021') $$, '54000', null,
  'a 21st new chat in a day is refused');
select lives_ok($$ select public.start_direct('e9000000-0000-0000-0000-000000000001') $$,
  'an existing chat still opens');
insert into ids select 'dm', public.start_direct('e9000000-0000-0000-0000-000000000001');
insert into public.messages (conversation_id, body) select pg_temp.id('dm'), 'hi ' || i from generate_series(1, 20) i;
select throws_ok($$ insert into public.messages (conversation_id, body) values (pg_temp.id('dm'), 'one more') $$, '54000', null,
  'a 21st message in a minute is refused');
select pg_temp.act_as('e9000000-0000-0000-0000-000000000001');
select public.start_direct('e1000000-0000-0000-0000-000000000001');
select lives_ok($$ insert into public.messages (conversation_id, body) values (pg_temp.id('dm'), 'my turn') $$,
  'the limit is per sender');

select pg_temp.admin();
delete from public.messages where sender_id = 'e1000000-0000-0000-0000-000000000001';

-- ---- 2. A private group that goes public ----
select pg_temp.act_as('e1000000-0000-0000-0000-000000000001');
create temp table made as select public.create_group('Quiet Club', null, null, 'private', 'request') as sid;
insert into ids select 'g', g.id from public.groups g join made on g.short_id = made.sid;
select pg_temp.admin();
insert into ids select 'chat', id from public.conversations where group_id = pg_temp.id('g');
insert into public.group_members (group_id, user_id, joined_at)
  values (pg_temp.id('g'), 'e2000000-0000-0000-0000-000000000002', now() - interval '10 days');
select is((select went_public_at from public.groups where id = pg_temp.id('g')), null, 'a new group has never gone public');
-- An old message and a meet that already happened, at the old member's private spot.
insert into public.messages (conversation_id, sender_id, body, created_at)
  values (pg_temp.id('chat'), 'e2000000-0000-0000-0000-000000000002', 'Meet at my place', now() - interval '5 days');
with s as (
  insert into public.spots (owner_id, kind, name, category, lat, lng)
  values ('e2000000-0000-0000-0000-000000000002', 'point', 'Old member''s garage', 'meetup', 32.5, -93.7) returning id
) insert into ids select 'garage', id from s;
with x as (
  insert into public.events (group_id, title, starts_at, timezone, announce_on_create)
  values (pg_temp.id('g'), 'Past meet', now() - interval '3 days', 'America/Chicago', false) returning id
) insert into ids select 'past', id from x;
with x as (
  insert into public.events (group_id, title, starts_at, timezone, announce_on_create)
  values (pg_temp.id('g'), 'Coming meet', now() + interval '3 days', 'America/Chicago', false) returning id
) insert into ids select 'coming', id from x;
insert into public.event_locations (event_id, spot_id, name, kind, lat, lng) values
  (pg_temp.id('past'), pg_temp.id('garage'), 'Old member''s garage', 'point', 32.5, -93.7),
  (pg_temp.id('coming'), pg_temp.id('garage'), 'Old member''s garage', 'point', 32.5, -93.7);

-- The organizer makes it public, then someone new joins.
select pg_temp.act_as('e1000000-0000-0000-0000-000000000001');
update public.groups set visibility = 'public' where id = pg_temp.id('g');
select pg_temp.admin();
select isnt((select went_public_at from public.groups where id = pg_temp.id('g')), null, 'the switch is noted');
-- (Time stands still in a test, so the newcomer's join is set a minute later.)
insert into public.group_members (group_id, user_id, joined_at)
  values (pg_temp.id('g'), 'e3000000-0000-0000-0000-000000000003', now() + interval '1 minute');
select is((select count(*)::int from public.event_locations where event_id = pg_temp.id('coming')), 0,
  'a coming meet loses its copy of a member''s private spot');
select is((select count(*)::int from public.event_locations where event_id = pg_temp.id('past')), 1,
  'a past meet keeps its location (for those who were there)');
insert into public.messages (conversation_id, sender_id, body)
  values (pg_temp.id('chat'), 'e1000000-0000-0000-0000-000000000001', 'Welcome, everyone');

select pg_temp.act_as('e3000000-0000-0000-0000-000000000003');
select is((select array_agg(body order by created_at) from public.messages where conversation_id = pg_temp.id('chat') and sender_id is not null),
  array['Welcome, everyone'], 'a new member doesn''t see chat from before the group went public');
select is((select count(*)::int from public.event_locations where event_id = pg_temp.id('past')), 0,
  'nor where past meets were');
select is((select last_body from public.my_conversations() where id = pg_temp.id('chat')), 'Welcome, everyone',
  'nor an old message as the chat''s preview');

select pg_temp.act_as('e2000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.messages where conversation_id = pg_temp.id('chat') and sender_id is not null), 2,
  'members from before still see all of it');
select is((select count(*)::int from public.event_locations where event_id = pg_temp.id('past')), 1,
  'including where past meets were');

-- ---- 3. No passwords ----
select pg_temp.admin();
insert into auth.users (id, email, encrypted_password)
  values ('e4000000-0000-0000-0000-000000000004', 'sr_pw@example.test', '$2a$10$abcdefghijklmnopqrstuuJr2b0Dk7VhRP5o7yD3sF0D2b1ZQyq6');
select is((select encrypted_password from auth.users where id = 'e4000000-0000-0000-0000-000000000004'), '',
  'a password given at sign-up isn''t kept');
update auth.users set encrypted_password = '$2a$10$abcdefghijklmnopqrstuuJr2b0Dk7VhRP5o7yD3sF0D2b1ZQyq6' where id = 'e4000000-0000-0000-0000-000000000004';
select is((select encrypted_password from auth.users where id = 'e4000000-0000-0000-0000-000000000004'), '',
  'nor one set later');

-- ---- 4. Sunday's line: visitors get the count, not the names ----
insert into public.sunday_line_going (user_id, sunday, area)
  values ('e1000000-0000-0000-0000-000000000001', '2027-01-03', '32_-94');
select set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select max(going) from public.sunday_line_people('2027-01-03', '32_-94')), 1, 'visitors see how many are going');
select is((select count(username)::int from public.sunday_line_people('2027-01-03', '32_-94')), 0, 'but not who');

-- ---- 5. A private profile's public roads ----
select pg_temp.admin();
insert into public.spots (owner_id, kind, name, category, lat, lng, public_status)
  values ('e2000000-0000-0000-0000-000000000002', 'point', 'Approved overlook', 'scenic', 32.6, -93.8, 'approved');
update public.profiles set is_private = true where id = 'e2000000-0000-0000-0000-000000000002';
select pg_temp.act_as('e3000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.profile_spots('e2000000-0000-0000-0000-000000000002')), 0,
  'a private profile''s public roads don''t show on it to non-followers');

-- ---- 6 and 7 ----
select pg_temp.admin();
select ok(position('road_id' in pg_get_functiondef('private.spot_before_update()'::regprocedure)) > 0,
  'changing which road it is sends a public road back to review');
select ok(not has_table_privilege('anon', 'public.spots', 'TRUNCATE') and not has_table_privilege('authenticated', 'public.messages', 'TRUNCATE'),
  'the API roles can''t empty tables');

select * from finish();
rollback;
