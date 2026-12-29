-- Feedback and bug reports (plan 162). Run with: npx supabase test db
begin;
select plan(27);

insert into auth.users (id, email) values
  ('f1620000-0000-0000-0000-000000000001', 'boss162@example.test'),
  ('f1620000-0000-0000-0000-000000000002', 'ann162@example.test'),
  ('f1620000-0000-0000-0000-000000000003', 'ben162@example.test');
insert into public.profiles (id, username, display_name) values
  ('f1620000-0000-0000-0000-000000000001', 'boss162', 'Boss'),
  ('f1620000-0000-0000-0000-000000000002', 'ann162', 'Ann'),
  ('f1620000-0000-0000-0000-000000000003', 'ben162', 'Ben');
delete from private.site_admins;
insert into private.site_admins (user_id) values ('f1620000-0000-0000-0000-000000000001');
delete from private.feedback;

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.act_anon() returns void language sql as $$
  select set_config('role', 'anon', true),
         set_config('request.jwt.claims', '{"role":"anon"}', true);
$$;

-- ---- Sending ----
select pg_temp.act_anon();
select lives_ok($$ select public.send_feedback('bug', E'  The map\n  went blank  ', 'road', 'aaaaaaaaaaaa', 'iPhone, Safari 26') $$, 'someone signed out can send a bug');
select throws_ok($$ select public.send_feedback('rant', 'Hello there') $$, '22023', null, 'only the three kinds');
select throws_ok($$ select public.send_feedback('bug', '  x  ') $$, '22023', null, 'not an empty one');
select throws_ok($$ select public.send_feedback('bug', repeat('x', 2001)) $$, '22023', null, 'not an endless one');
select lives_ok($$ select public.send_feedback('idea', 'More roads', 'j/secret-invite', 'not a road', repeat('d', 200)) $$, 'a bad page or road is dropped, not an error');
select pg_temp.act_as('f1620000-0000-0000-0000-000000000002');
select lives_ok($$ select public.send_feedback('idea', 'Add a night mode') $$, 'a member can send an idea');
reset role;

select is((select body from private.feedback where kind = 'bug'), E'The map\n  went blank', 'kept as written, without the spaces around it');
select is((select page || ' ' || road_id || ' ' || device from private.feedback where kind = 'bug'), 'road aaaaaaaaaaaa iPhone, Safari 26', 'with the page, road and device');
select ok((select page is null and road_id is null and char_length(device) = 80 from private.feedback where body = 'More roads'), 'an address or a wrong road is never kept');
select is((select user_id from private.feedback where kind = 'bug'), null, 'signed out: nobody''s name');
select is((select user_id from private.feedback where body = 'Add a night mode'), 'f1620000-0000-0000-0000-000000000002'::uuid, 'signed in: theirs');

-- ---- The admin's notification ----
select is((select count(*)::int from public.notifications where kind = 'admin_feedback'), 3, 'one notification each');
select is((select count(*)::int from public.notifications where kind = 'admin_feedback' and user_id <> 'f1620000-0000-0000-0000-000000000001'), 0, 'only for the admin');
select is((select title from public.notifications where kind = 'admin_feedback' and detail ->> 'kind' = 'bug'), 'The map went blank', 'with what they wrote, on one line');
select is((select actor_id from public.notifications where kind = 'admin_feedback' and title = 'Add a night mode'), 'f1620000-0000-0000-0000-000000000002'::uuid, 'and who sent it');

-- ---- Who can read it ----
select pg_temp.act_anon();
select throws_ok($$ select public.admin_feedback() $$, '42501', null, 'signed-out visitors cannot read it');
select pg_temp.act_as('f1620000-0000-0000-0000-000000000002');
select throws_ok($$ select public.admin_feedback() $$, '42501', null, 'members cannot read it');
select throws_ok($$ select * from private.feedback $$, '42501', null, 'nor the table');
select throws_ok($$ select public.admin_feedback_done(gen_random_uuid(), true) $$, '42501', null, 'nor mark it done');

select pg_temp.act_as('f1620000-0000-0000-0000-000000000001');
select is(public.admin_feedback() ->> 'total', '3', 'the admin sees them all');
select lives_ok($$ select public.admin_feedback_done((select (x ->> 'id')::uuid from jsonb_array_elements(public.admin_feedback() -> 'items') x where x ->> 'kind' = 'bug'), true) $$, 'and marks one done');
select is(public.admin_feedback(true) ->> 'open', '2', 'which leaves two open');
select is(jsonb_array_length(public.admin_feedback(true) -> 'items') || ' ' || jsonb_array_length(public.admin_feedback(false) -> 'items'), '2 3', 'done ones stay in the history');

-- ---- Limits ----
select pg_temp.act_as('f1620000-0000-0000-0000-000000000003');
select lives_ok($$ select public.send_feedback('other', 'Note ' || n) from generate_series(1, 10) n $$, 'ten a day');
select throws_ok($$ select public.send_feedback('other', 'One more') $$, '54000', null, 'and then no more');
reset role;

-- ---- Leaving ----
delete from auth.users where id = 'f1620000-0000-0000-0000-000000000003';
select is((select count(*)::int from private.feedback where body like 'Note %'), 0, 'deleting an account takes its feedback with it');

-- ---- Trouble telling the admin never loses it ----
alter table public.notifications add constraint broken check (kind <> 'admin_feedback') not valid;
select pg_temp.act_anon();
select public.send_feedback('bug', 'Still kept');
reset role;
select is((select count(*)::int from private.feedback where body = 'Still kept'), 1, 'it is kept even if the notification fails');

select * from finish();
rollback;
