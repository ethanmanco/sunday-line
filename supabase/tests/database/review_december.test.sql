-- The December 13 review fixes (20270101000000_review_fixes_december.sql):
-- deleting meets, bad time zones, leaving and removal, a group going public,
-- kept stops, edits after a block, and limits on repeats.
begin;
select plan(52);

insert into auth.users (id, email) values
  ('da000000-0000-0000-0000-000000000001', 'da@example.test'),
  ('db000000-0000-0000-0000-000000000002', 'db@example.test'),
  ('dc000000-0000-0000-0000-000000000003', 'dc@example.test'),
  ('dd000000-0000-0000-0000-000000000004', 'dd@example.test');
insert into public.profiles (id, username, display_name, created_at) values
  ('da000000-0000-0000-0000-000000000001', 'rd_org', 'Org', now() - interval '30 days'),
  ('db000000-0000-0000-0000-000000000002', 'rd_mod', 'Mod', now() - interval '30 days'),
  ('dc000000-0000-0000-0000-000000000003', 'rd_mem', 'Mem', now() - interval '30 days'),
  ('dd000000-0000-0000-0000-000000000004', 'rd_out', 'Out', now() - interval '30 days');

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
create or replace function pg_temp.posts(words text) returns int language sql as $$
  select count(*)::int from public.messages m join public.conversations c on c.id = m.conversation_id
  where c.group_id = (select v from ids where k = 'g') and m.sender_id is null and m.body like words
$$;

-- A private group: Org organizes, Mod manages events and members, Mem is in it.
select pg_temp.act_as('da000000-0000-0000-0000-000000000001');
create temp table made as select public.create_group('Review Club', null, null, 'private', 'request') as sid;
insert into ids select 'g', g.id from public.groups g join made on g.short_id = made.sid;
select pg_temp.admin();
insert into public.group_members (group_id, user_id, role, permissions) values
  (pg_temp.id('g'), 'db000000-0000-0000-0000-000000000002', 'moderator', '{events,remove,invites}');
insert into public.group_members (group_id, user_id) values (pg_temp.id('g'), 'dc000000-0000-0000-0000-000000000003');

-- ---- Deleting a meet that has automatic posts ----
select pg_temp.act_as('da000000-0000-0000-0000-000000000001');
with x as (
  insert into public.events (group_id, title, starts_at, timezone, announce_on_create)
  values (pg_temp.id('g'), 'Gone meet', now() + interval '3 days', 'America/Chicago', true) returning id
) insert into ids select 'gone', id from x;
select is(pg_temp.posts('New event: Gone meet%'), 1, 'the meet was announced');
select lives_ok($$ delete from public.events where id = pg_temp.id('gone') $$, 'a meet with chat posts can be deleted');
select is((select count(*)::int from public.events where id = pg_temp.id('gone')), 0, 'and it is gone');
select is(pg_temp.posts('New event: Gone meet%'), 0, 'with its posts');

-- ---- Trying again after a lost answer ----
select lives_ok($$ insert into public.events (id, group_id, title, starts_at, timezone, announce_on_create)
  values ('de000000-0000-0000-0000-0000000000e1', pg_temp.id('g'), 'Once only', now() + interval '3 days', 'America/Chicago', true) $$,
  'the form can pick the new event''s ID');
select throws_ok($$ insert into public.events (id, group_id, title, starts_at, timezone, announce_on_create)
  values ('de000000-0000-0000-0000-0000000000e1', pg_temp.id('g'), 'Once only', now() + interval '3 days', 'America/Chicago', true) $$,
  '23505', null, 'so a second try is refused as already there');
select is(pg_temp.posts('New event: Once only%'), 1, 'with one post');

-- ---- Time zones ----
select throws_ok(
  $$ insert into public.events (group_id, title, starts_at, timezone) values (pg_temp.id('g'), 'Nowhere', now() + interval '3 days', 'Bogus/Zone') $$,
  '22023', null, 'an unknown time zone is refused');
with x as (
  insert into public.events (group_id, title, starts_at, timezone, announce_on_create, remind_before_minutes, remind_day_of)
  values (pg_temp.id('g'), 'Good meet', now() + interval '2 days', 'America/Chicago', false, 60, false) returning id
) insert into ids select 'good', id from x;
select throws_ok($$ update public.events set timezone = 'Mars/Crater' where id = pg_temp.id('good') $$, '22023', null,
  'on an update too');

-- One broken event (as if saved before the check) doesn't stop the others.
with x as (
  insert into public.events (group_id, title, starts_at, timezone, announce_on_create, remind_before_minutes, remind_day_of)
  values (pg_temp.id('g'), 'Broken meet', now() + interval '1 day', 'America/Chicago', false, 60, false) returning id
) insert into ids select 'broken', id from x;
select pg_temp.admin();
alter table public.events disable trigger user;
update public.events set timezone = 'Bogus/Zone', starts_at = now() + interval '30 minutes', sent_reminder_at = null where id = pg_temp.id('broken');
update public.events set starts_at = now() + interval '40 minutes', sent_reminder_at = null where id = pg_temp.id('good');
alter table public.events enable trigger user;
select lives_ok($$ select private.run_event_jobs() $$, 'the reminder job gets past a broken event');
select is(pg_temp.posts('Coming up: Good meet%'), 1, 'and still reminds people about the good one');
delete from public.events where id in (pg_temp.id('broken'), pg_temp.id('good'));

-- ---- Chat posts off means off; back on is said ----
select pg_temp.act_as('da000000-0000-0000-0000-000000000001');
with x as (
  insert into public.events (group_id, title, starts_at, timezone, announce_on_create)
  values (pg_temp.id('g'), 'Quiet meet', now() + interval '3 days', 'America/Chicago', false) returning id
) insert into ids select 'quiet', id from x;
update public.events set starts_at = now() + interval '4 days' where id = pg_temp.id('quiet');
update public.events set status = 'cancelled' where id = pg_temp.id('quiet');
select is(pg_temp.posts('%Quiet meet%'), 0, 'with chat posts off, a time change and a cancellation post nothing');
update public.events set announce_on_create = true where id = pg_temp.id('quiet');
update public.events set status = 'scheduled' where id = pg_temp.id('quiet');
select is(pg_temp.posts('Back on: Quiet meet%'), 1, 'putting a meet back on is posted');

-- ---- "The location is out" waits for a location ----
with x as (insert into public.spots (kind, name, category, lat, lng) values ('point', 'Org lot', 'meetup', 32.5, -93.7) returning id)
insert into ids select 'orgspot', id from x;
with x as (
  insert into public.events (group_id, title, starts_at, timezone, announce_on_create, location_release_minutes, remind_before_minutes, remind_day_of)
  values (pg_temp.id('g'), 'Late spot', now() + interval '3 days', 'America/Chicago', false, 60, null, false) returning id
) insert into ids select 'late', id from x;
select pg_temp.act_as('dc000000-0000-0000-0000-000000000003');
insert into public.event_rsvps (event_id, status) values (pg_temp.id('late'), 'going');
select pg_temp.admin();
alter table public.events disable trigger user;
update public.events set starts_at = now() + interval '30 minutes' where id = pg_temp.id('late');
alter table public.events enable trigger user;
select private.run_event_jobs();
select is((select count(*)::int from public.notifications where kind = 'event_location' and event_id = pg_temp.id('late')), 0,
  'no one is told the location is out when there is none');
select pg_temp.act_as('da000000-0000-0000-0000-000000000001');
select public.set_event_location(pg_temp.id('late'), pg_temp.id('orgspot'));
select pg_temp.admin();
select private.run_event_jobs();
select is((select count(*)::int from public.notifications where kind = 'event_location' and event_id = pg_temp.id('late')), 1,
  'and they are told once it is picked');
select is(pg_temp.posts('The location for Late spot is out%'), 1, 'in the chat too');

-- A route with no spot yet: said as the route, and the spot is still announced later.
select pg_temp.act_as('da000000-0000-0000-0000-000000000001');
with x as (
  insert into public.events (group_id, title, starts_at, timezone, announce_on_create, location_release_minutes, remind_before_minutes, remind_day_of)
  values (pg_temp.id('g'), 'Route first', now() + interval '3 days', 'America/Chicago', false, 60, null, false) returning id
) insert into ids select 'routefirst', id from x;
select public.set_event_route(pg_temp.id('routefirst'), '[{"road_id": "bbbbbbbbbbb1", "name": "Skyway", "from": [-84.3, 35.3], "to": [-84.0, 35.35], "miles": 18.2}]');
select pg_temp.act_as('dc000000-0000-0000-0000-000000000003');
insert into public.event_rsvps (event_id, status) values (pg_temp.id('routefirst'), 'going');
select pg_temp.admin();
alter table public.events disable trigger user;
update public.events set starts_at = now() + interval '30 minutes' where id = pg_temp.id('routefirst');
alter table public.events enable trigger user;
select private.run_event_jobs();
select private.run_event_jobs();
select is(pg_temp.posts('The route for Route first is out%'), 1, 'a route with no spot is posted once, as the route');
select is((select count(*)::int from public.notifications where kind = 'event_location' and event_id = pg_temp.id('routefirst')), 0,
  'and nobody is told the location is out');
select pg_temp.act_as('da000000-0000-0000-0000-000000000001');
select public.set_event_location(pg_temp.id('routefirst'), pg_temp.id('orgspot'));
select pg_temp.admin();
select private.run_event_jobs();
select is((select count(*)::int from public.notifications where kind = 'event_location' and event_id = pg_temp.id('routefirst')), 1,
  'until the spot is picked');
delete from public.events where id = pg_temp.id('routefirst');

-- ---- Stops keep their place ----
select pg_temp.act_as('da000000-0000-0000-0000-000000000001');
with x as (
  insert into public.events (group_id, title, starts_at, timezone, announce_on_create)
  values (pg_temp.id('g'), 'Stops day', now() + interval '5 days', 'America/Chicago', false) returning id
) insert into ids select 'stops', id from x;
select public.set_event_route(pg_temp.id('stops'), '[{"road_id": "bbbbbbbbbbb1", "name": "Skyway", "from": [-84.3, 35.3], "to": [-84.0, 35.35], "miles": 18.2}]');
with x as (insert into public.spots (kind, name, category, lat, lng) values ('point', 'Old diner', 'food', 35.31, -84.1) returning id)
insert into ids select 'diner', id from x;
select public.set_event_stops(pg_temp.id('stops'), jsonb_build_array(
  jsonb_build_object('spot_id', pg_temp.id('orgspot'), 'after_road', 0, 'purpose', 'meet'),
  jsonb_build_object('spot_id', pg_temp.id('diner'), 'after_road', 1, 'purpose', 'food')));
delete from public.spots where id = pg_temp.id('diner');
-- Mod, who may not pick Org's own spot, moves the stops around.
select pg_temp.act_as('db000000-0000-0000-0000-000000000002');
select throws_ok($$ select public.set_event_stops(pg_temp.id('stops'), jsonb_build_array(
  jsonb_build_object('spot_id', pg_temp.id('orgspot'), 'after_road', 0, 'purpose', 'meet'))) $$, '42501', null,
  'another manager still can''t pick someone''s own spot anew');
select lives_ok($$ select public.set_event_stops(pg_temp.id('stops'), jsonb_build_array(
  jsonb_build_object('spot_id', null, 'kept', 2, 'after_road', 0, 'purpose', 'food', 'note', 'Eat first'),
  jsonb_build_object('spot_id', pg_temp.id('orgspot'), 'kept', 1, 'after_road', 1, 'purpose', 'meet'),
  jsonb_build_object('spot_id', null, 'after_road', 1, 'purpose', 'finish'))) $$,
  'but can edit the meet with its saved places kept');
select is((select array_agg(name order by position) from public.event_stops where event_id = pg_temp.id('stops')),
  array['Old diner', 'Org lot', 'End of Skyway'], 'a deleted spot''s stop keeps its place, and a road end is still a road end');
select throws_ok($$ select public.set_event_stops(pg_temp.id('stops'), jsonb_build_array(
  jsonb_build_object('spot_id', null, 'kept', 3, 'after_road', 0, 'purpose', 'food'))) $$, '23514', null,
  'a road end can''t be kept as a place of its own');

-- ---- Leaving and being removed ----
select pg_temp.act_as('dc000000-0000-0000-0000-000000000003');
insert into public.event_rsvps (event_id, status) values (pg_temp.id('stops'), 'going');
with x as (insert into public.spots (kind, name, category, lat, lng) values ('point', 'Mem secret', 'scenic', 32.1, -93.1) returning id)
insert into ids select 'secret', id from x;
select public.add_spot_to_group(pg_temp.id('secret'), pg_temp.id('g'));
select pg_temp.act_as('da000000-0000-0000-0000-000000000001');
create temp table link as select public.create_invite(pg_temp.id('g'), null, null, null) as token;
grant select on link to authenticated;
select pg_temp.act_as('db000000-0000-0000-0000-000000000002');
select public.remove_member(pg_temp.id('g'), 'dc000000-0000-0000-0000-000000000003');
select pg_temp.admin();
select is((select count(*)::int from public.event_rsvps where user_id = 'dc000000-0000-0000-0000-000000000003'), 0, 'a removed member''s RSVPs go');
select is((select count(*)::int from public.spot_groups where spot_id = pg_temp.id('secret')), 0, 'and so do their spots in a private group');
delete from public.notifications;
update public.events set starts_at = starts_at + interval '1 hour' where id = pg_temp.id('stops');
select is((select count(*)::int from public.notifications where user_id = 'dc000000-0000-0000-0000-000000000003'), 0,
  'they hear nothing more about its meets');
select pg_temp.act_as('dc000000-0000-0000-0000-000000000003');
select throws_like($$ select public.redeem_invite((select token from link)) $$, 'You were removed%', 'an open link doesn''t let them back in');
delete from public.profiles where id = 'dc000000-0000-0000-0000-000000000003';
insert into public.profiles (id, username, display_name) values ('dc000000-0000-0000-0000-000000000003', 'rd_mem', 'Mem');
select throws_like($$ select public.redeem_invite((select token from link)) $$, 'You were removed%', 'nor does remaking their profile');
-- The old profile's spot went with it: the same one again, for the tests below.
delete from ids where k = 'secret';
with x as (insert into public.spots (kind, name, category, lat, lng) values ('point', 'Mem secret', 'scenic', 32.1, -93.1) returning id)
insert into ids select 'secret', id from x;
select pg_temp.act_as('dd000000-0000-0000-0000-000000000004');
select lives_ok($$ select public.redeem_invite((select token from link)) $$, 'it still works for someone else');
select pg_temp.act_as('db000000-0000-0000-0000-000000000002');
select public.invite_to_group(pg_temp.id('g'), 'rd_mem');
select pg_temp.act_as('dc000000-0000-0000-0000-000000000003');
select lives_ok($$ select public.answer_group_invite(pg_temp.id('g'), true) $$, 'a direct invite does let them back');
select pg_temp.admin();
select is((select count(*)::int from private.group_removals), 0, 'and clears the removal');

-- ---- Dead links say nothing about a private group ----
update public.group_invites set revoked_at = now() where group_id = pg_temp.id('g');
delete from public.group_members where group_id = pg_temp.id('g') and user_id = 'dd000000-0000-0000-0000-000000000004';
select pg_temp.act_as('dd000000-0000-0000-0000-000000000004');
select is((select count(*)::int from public.invite_preview((select token from link))), 0, 'a revoked link shows nothing about a private group');

-- ---- A private group going public ----
select pg_temp.act_as('dc000000-0000-0000-0000-000000000003');
select public.add_spot_to_group(pg_temp.id('secret'), pg_temp.id('g'));
select pg_temp.act_as('da000000-0000-0000-0000-000000000001');
select public.add_spot_to_group(pg_temp.id('orgspot'), pg_temp.id('g'));
update public.groups set visibility = 'public' where id = pg_temp.id('g');
select pg_temp.admin();
select is((select array_agg(s.name) from public.spot_groups sg join public.spots s on s.id = sg.spot_id where sg.group_id = pg_temp.id('g')),
  array['Org lot'], 'going public takes other people''s spots off the group and keeps the organizer''s');

-- ---- Edits after a block ----
insert into public.conversations (id, kind, direct_key) values
  ('d1000000-0000-0000-0000-000000000001', 'direct', private.direct_key('dc000000-0000-0000-0000-000000000003', 'dd000000-0000-0000-0000-000000000004'));
insert into public.conversation_members (conversation_id, user_id) values
  ('d1000000-0000-0000-0000-000000000001', 'dc000000-0000-0000-0000-000000000003'),
  ('d1000000-0000-0000-0000-000000000001', 'dd000000-0000-0000-0000-000000000004');
insert into public.messages (id, conversation_id, sender_id, body) values
  ('d2000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'dd000000-0000-0000-0000-000000000004', 'hello');
select pg_temp.act_as('dd000000-0000-0000-0000-000000000004');
select lives_ok($$ update public.messages set body = 'hello there' where id = 'd2000000-0000-0000-0000-000000000001' $$, 'you can edit your own message');
select pg_temp.act_as('dc000000-0000-0000-0000-000000000003');
insert into public.blocks (blocked_id) values ('dd000000-0000-0000-0000-000000000004');
select pg_temp.act_as('dd000000-0000-0000-0000-000000000004');
select throws_ok($$ update public.messages set body = 'new words' where id = 'd2000000-0000-0000-0000-000000000001' $$, '42501', null,
  'but not once you''re blocked');
select pg_temp.admin();
select is((select body from public.messages where id = 'd2000000-0000-0000-0000-000000000001'), 'hello there', 'the old words stay');

-- ---- Chat photos ----
insert into storage.objects (bucket_id, name, owner_id)
select 'message-media', 'x/dc000000-0000-0000-0000-000000000003-' || i || '.webp', 'dc000000-0000-0000-0000-000000000003' from generate_series(1, 49) i;
select pg_temp.act_as('dc000000-0000-0000-0000-000000000003');
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id)
  select 'message-media', c.id || '/' || auth.uid() || '-a.webp', auth.uid()::text from public.conversations c where c.group_id = pg_temp.id('g') $$,
  'the 50th chat photo of the day is fine');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id)
  select 'message-media', c.id || '/' || auth.uid() || '-b.webp', auth.uid()::text from public.conversations c where c.group_id = pg_temp.id('g') $$,
  '42501', null, 'the 51st is refused');

-- ---- Road lines ----
select pg_temp.act_as('dd000000-0000-0000-0000-000000000004');
select throws_ok(
  $$ insert into public.spots (kind, name, lat, lng, line) values ('road', 'Bad line', 32.4, -93.8, repeat('~', 11) || '^' || repeat('~', 11) || '^' || repeat('~', 11) || '^') $$,
  '23514', null, 'a line that can''t be read isn''t saved');
select lives_ok($$ insert into public.spots (kind, name, lat, lng, line) values ('road', 'Good line', 32.4, -93.8, '_p~iF~ps|U_ulLnnqC') $$,
  'a normal one is');
select pg_temp.admin();
alter table public.spots disable trigger user;
update public.spots set line = repeat('~', 11) || '^' || repeat('~', 11) || '^' || repeat('~', 11) || '^' where name = 'Good line';
alter table public.spots enable trigger user;
select pg_temp.act_as('da000000-0000-0000-0000-000000000001');
select lives_ok($$ select public.add_heads_up('debris', -93.8, 32.4) $$, 'and one saved before the check doesn''t stop a heads-up nearby');

-- ---- Repeated notifications ----
select pg_temp.admin();
delete from public.notifications;
select pg_temp.act_as('db000000-0000-0000-0000-000000000002');
do $$ begin
  for i in 1..6 loop
    insert into public.follows (followee_id) values ('da000000-0000-0000-0000-000000000001');
    delete from public.follows where follower_id = auth.uid() and followee_id = 'da000000-0000-0000-0000-000000000001';
  end loop;
end $$;
select pg_temp.admin();
select is((select count(*)::int from public.notifications where user_id = 'da000000-0000-0000-0000-000000000001' and kind = 'new_follower'), 3,
  'following over and over notifies 3 times a day at most');
update private.notify_log set since = now() - interval '25 hours';
select pg_temp.act_as('db000000-0000-0000-0000-000000000002');
insert into public.follows (followee_id) values ('da000000-0000-0000-0000-000000000001');
select pg_temp.admin();
select is((select count(*)::int from public.notifications where user_id = 'da000000-0000-0000-0000-000000000001' and kind = 'new_follower'), 4,
  'and again the next day');

-- ---- Withdrawn join requests ----
select pg_temp.act_as('dd000000-0000-0000-0000-000000000004');
insert into public.join_requests (group_id) values (pg_temp.id('g'));
select pg_temp.admin();
select is((select count(*)::int from public.notifications where kind = 'join_request'), 1, 'a join request tells the organizer');
select pg_temp.act_as('dd000000-0000-0000-0000-000000000004');
delete from public.join_requests where group_id = pg_temp.id('g') and user_id = auth.uid();
select pg_temp.admin();
select is((select count(*)::int from public.notifications where kind = 'join_request'), 0, 'withdrawing it takes that back');

-- ---- Sunday areas ----
select pg_temp.act_as('dd000000-0000-0000-0000-000000000004');
create temp table sunday as select (current_date + ((7 - extract(dow from current_date)::int) % 7)) as d;
insert into public.sunday_line_going (sunday, area) select d, a from sunday, unnest(array['32_-94', '33_-94', '34_-94']) a;
select throws_ok($$ insert into public.sunday_line_going (sunday, area) select d, '35_-94' from sunday $$, '54000', null, 'three areas a Sunday is the limit');
select throws_ok($$ insert into public.sunday_line_going (sunday, area) select d, '33_-94' from sunday $$, '23505', null, 'one you''re already in for is just that');

-- ---- An organizer's account going away ----
select pg_temp.admin();
delete from public.profiles where id = 'da000000-0000-0000-0000-000000000001';
select is((select user_id from public.group_members where group_id = pg_temp.id('g') and role = 'organizer'),
  'db000000-0000-0000-0000-000000000002'::uuid, 'the group passes to a moderator');
delete from public.profiles where id = 'db000000-0000-0000-0000-000000000002';
select is((select user_id from public.group_members where group_id = pg_temp.id('g') and role = 'organizer'),
  'dc000000-0000-0000-0000-000000000003'::uuid, 'then to a member');
delete from public.profiles where id = 'dc000000-0000-0000-0000-000000000003';
select is((select count(*)::int from public.groups where id = pg_temp.id('g')), 0, 'and goes when nobody is left');

-- ---- A group that lost its organizer before this ----
select pg_temp.act_as('dd000000-0000-0000-0000-000000000004');
create temp table made3 as select public.create_group('Lost Club', null, null, 'private', 'request') as sid;
select pg_temp.admin();
insert into ids select 'lost', g.id from public.groups g join made3 on g.short_id = made3.sid;
update public.group_members set role = 'member' where group_id = pg_temp.id('lost');
select private.hand_on_group(pg_temp.id('lost'));
select is((select role::text from public.group_members where group_id = pg_temp.id('lost')), 'organizer', 'its longest-serving member takes over');

-- ---- Deleting a whole group still works ----
select pg_temp.act_as('dd000000-0000-0000-0000-000000000004');
create temp table made2 as select public.create_group('Short Club', null, null, 'private', 'request') as sid;
insert into public.events (group_id, title, starts_at, timezone, announce_on_create)
select g.id, 'Only meet', now() + interval '3 days', 'America/Chicago', true from public.groups g join made2 on g.short_id = made2.sid;
select lives_ok($$ delete from public.groups g using made2 where g.short_id = made2.sid $$, 'a group with a meet and posts can be deleted');

select * from finish();
rollback;
