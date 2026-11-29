-- Saturday reminders (plan 12.3).
begin;
select plan(15);
delete from public.sunday_line_reminders;

insert into auth.users (id, email) values
  ('13a00000-0000-0000-0000-000000000001', 'sr1@example.test'),
  ('13b00000-0000-0000-0000-000000000002', 'sr2@example.test');
insert into public.profiles (id, username, display_name) values
  ('13a00000-0000-0000-0000-000000000001', 'sr_one', 'One'),
  ('13b00000-0000-0000-0000-000000000002', 'sr_two', 'Two');
create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

select pg_temp.act_as('13a00000-0000-0000-0000-000000000001');
select lives_ok($$ insert into public.sunday_line_reminders (user_id) values ('13a00000-0000-0000-0000-000000000001') $$, 'a member turns it on');
select throws_ok($$ insert into public.sunday_line_reminders (user_id) values ('13b00000-0000-0000-0000-000000000002') $$, '42501', null, 'not for someone else');
select throws_ok($$ update public.sunday_line_reminders set last_sunday = null $$, '42501', null, 'nobody resets their own mark');
select throws_ok($$ select private.send_sunday_line_reminders() $$, '42501', null, 'members cannot send reminders');
select pg_temp.act_as('13b00000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.sunday_line_reminders), 0, 'nobody sees who else has it on');
select set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select * from public.sunday_line_reminders $$, '42501', null, 'visitors cannot read it');

select set_config('role', 'postgres', true);
-- Winter: 11 AM Central is 17:00 UTC. Sat Dec 5, 2026.
select is(private.send_sunday_line_reminders('2026-12-05 16:50+00'), 0, 'not before 11');
select is(private.send_sunday_line_reminders('2026-12-06 17:10+00'), 0, 'not on Sunday');
select is(private.send_sunday_line_reminders('2026-12-05 17:00+00'), 1, 'Saturday at 11 Central, to the one who asked');
select is(private.send_sunday_line_reminders('2026-12-05 17:10+00'), 0, 'once');
delete from public.notifications where user_id = '13a00000-0000-0000-0000-000000000001';
select is(private.send_sunday_line_reminders('2026-12-05 17:20+00'), 0, 'clearing it does not bring it back');
select is(private.send_sunday_line_reminders('2026-12-12 17:00+00'), 1, 'and again the next week');
-- Summer: 11 AM Central is 16:00 UTC. Sat Jul 3, 2027.
select is(private.send_sunday_line_reminders('2027-07-03 16:00+00') + private.send_sunday_line_reminders('2027-07-03 17:00+00'), 1, 'daylight time: once, at 11');
select is((select count(*)::int from public.notifications where kind = 'sunday_line' and user_id = '13b00000-0000-0000-0000-000000000002'), 0, 'nobody else is told');
select is((select count(*)::int from cron.job where jobname = 'sunday-line-saturday'), 1, 'it is scheduled');
select * from finish();
rollback;
