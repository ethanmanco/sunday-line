-- Follow-ups to the security review (20270104000000_security_followups.sql):
-- chat photos from before a group went public, and the new-chat cap counting
-- only chats you started.
begin;
select plan(5);

insert into auth.users (id, email) values
  ('f1000000-0000-0000-0000-000000000001', 'sf_org@example.test'),
  ('f2000000-0000-0000-0000-000000000002', 'sf_old@example.test'),
  ('f3000000-0000-0000-0000-000000000003', 'sf_new@example.test');
insert into public.profiles (id, username, display_name) values
  ('f1000000-0000-0000-0000-000000000001', 'sf_org', 'Org'),
  ('f2000000-0000-0000-0000-000000000002', 'sf_old', 'Old member'),
  ('f3000000-0000-0000-0000-000000000003', 'sf_new', 'New member');
insert into auth.users (id, email)
  select ('f9000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'sf_p' || i || '@example.test'
  from generate_series(1, 20) i;
insert into public.profiles (id, username, display_name)
  select ('f9000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'sf_p' || i, 'Person ' || i
  from generate_series(1, 20) i;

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

-- ---- Chats others start with you don't use up your own ----
do $$
declare i int;
begin
  for i in 1..20 loop
    perform pg_temp.act_as(('f9000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid);
    perform public.start_direct('f1000000-0000-0000-0000-000000000001');
  end loop;
end $$;
select pg_temp.act_as('f1000000-0000-0000-0000-000000000001');
select lives_ok($$ select public.start_direct('f2000000-0000-0000-0000-000000000002') $$,
  'after 20 people message someone, they can still start a chat');
select pg_temp.admin();
select is((select started_by from public.conversations
  where direct_key = private.direct_key('f1000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000002')),
  'f1000000-0000-0000-0000-000000000001'::uuid, 'the chat notes who started it');

-- ---- Chat photos from before a group went public ----
select pg_temp.act_as('f1000000-0000-0000-0000-000000000001');
create temp table made as select public.create_group('Photo Club', null, null, 'private', 'request') as sid;
insert into ids select 'g', g.id from public.groups g join made on g.short_id = made.sid;
select pg_temp.admin();
insert into ids select 'chat', id from public.conversations where group_id = pg_temp.id('g');
insert into public.group_members (group_id, user_id, joined_at)
  values (pg_temp.id('g'), 'f2000000-0000-0000-0000-000000000002', now() - interval '10 days');
insert into storage.objects (bucket_id, name, owner_id, created_at) values
  ('message-media', pg_temp.id('chat') || '/f2000000-0000-0000-0000-000000000002-old.webp', 'f2000000-0000-0000-0000-000000000002', now() - interval '5 days');

select pg_temp.act_as('f1000000-0000-0000-0000-000000000001');
update public.groups set visibility = 'public' where id = pg_temp.id('g');
select pg_temp.admin();
-- (Time stands still in a test, so the newcomer's join is set a minute later.)
insert into public.group_members (group_id, user_id, joined_at)
  values (pg_temp.id('g'), 'f3000000-0000-0000-0000-000000000003', now() + interval '1 minute');
insert into storage.objects (bucket_id, name, owner_id) values
  ('message-media', pg_temp.id('chat') || '/f1000000-0000-0000-0000-000000000001-new.webp', 'f1000000-0000-0000-0000-000000000001');

select pg_temp.act_as('f3000000-0000-0000-0000-000000000003');
select is((select array_agg(name order by name) from storage.objects where bucket_id = 'message-media' and name like pg_temp.id('chat') || '/%'),
  array[pg_temp.id('chat') || '/f1000000-0000-0000-0000-000000000001-new.webp'],
  'a new member gets only the photos sent after the group went public');
select pg_temp.act_as('f2000000-0000-0000-0000-000000000002');
select is((select count(*)::int from storage.objects where bucket_id = 'message-media' and name like pg_temp.id('chat') || '/%'), 2,
  'members from before still get them all');
select pg_temp.act_as('f9000000-0000-0000-0000-000000000001');
select is((select count(*)::int from storage.objects where bucket_id = 'message-media' and name like pg_temp.id('chat') || '/%'), 0,
  'and people outside the group get none');

select * from finish();
rollback;
