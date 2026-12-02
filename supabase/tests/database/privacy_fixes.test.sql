-- Privacy fixes from the code review (plan 13.15). Run with: npx supabase test db
begin;
select plan(7);

-- Who asked for a score, and who added a group spot, can't be read.
select is(has_column_privilege('anon', 'public.road_scores', 'requested_by', 'select'), false, 'visitors can''t see who asked for a score');
select is(has_column_privilege('authenticated', 'public.road_scores', 'requested_by', 'select'), false, 'members can''t either');
select is(has_column_privilege('anon', 'public.road_scores', 'scores', 'select'), true, 'scores are still readable');
select is(has_column_privilege('anon', 'public.spot_groups', 'added_by', 'select'), false, 'visitors can''t see who added a group spot');
select is(has_column_privilege('authenticated', 'public.profiles', 'terms_accepted_at', 'select'), false,
  'members can''t see when others accepted the terms');

-- A held chat from someone you blocked stays held when you go public.
insert into auth.users (id, email) values
  ('5f000000-0000-0000-0000-000000000001', 'pf_priv@example.test'),
  ('5f000000-0000-0000-0000-000000000002', 'pf_sender@example.test');
insert into public.profiles (id, username, display_name, is_private) values
  ('5f000000-0000-0000-0000-000000000001', 'pf_priv', 'Private One', true),
  ('5f000000-0000-0000-0000-000000000002', 'pf_sender', 'Sender One', false);
create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create temp table c (v uuid);
grant all on c to authenticated;
select pg_temp.act_as('5f000000-0000-0000-0000-000000000002');
insert into c select public.start_direct('5f000000-0000-0000-0000-000000000001');
insert into public.messages (conversation_id, body) select v, 'hello there' from c;
reset role;
select is((select pending from public.conversation_members where user_id = '5f000000-0000-0000-0000-000000000001'), true,
  'a message to a private member waits');
insert into public.blocks (blocker_id, blocked_id) values ('5f000000-0000-0000-0000-000000000001', '5f000000-0000-0000-0000-000000000002');
update public.profiles set is_private = false where id = '5f000000-0000-0000-0000-000000000001';
select is((select pending from public.conversation_members where user_id = '5f000000-0000-0000-0000-000000000001'), true,
  'going public doesn''t release a chat from someone you blocked');

select * from finish();
rollback;
