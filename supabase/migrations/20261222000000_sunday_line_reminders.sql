-- Saturday reminder that this Sunday's line is up (plan 12.3). Opt-in. Only
-- that someone wants it is kept here: the part of the map stays on their
-- device, and the reminder links to /sunday, which fills it in there.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'follow_request', 'new_follower', 'follow_accepted',
  'group_invite', 'join_request', 'join_approved',
  'event_new', 'event_changed', 'event_cancelled', 'event_soon', 'event_location',
  'message', 'mention',
  'road_scored', 'spot_reviewed', 'group_spot_proposed', 'group_spot_accepted',
  'road_check_helped', 'admin_road_check', 'admin_spot_review',
  'heads_up_on_road',
  'sunday_line'
));

create table public.sunday_line_reminders (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- The last Sunday they were reminded about, so each goes out once.
  last_sunday date
);
alter table public.sunday_line_reminders enable row level security;
create policy "See your own reminder" on public.sunday_line_reminders
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Turn your reminder on" on public.sunday_line_reminders
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Turn your reminder off" on public.sunday_line_reminders
  for delete to authenticated using (user_id = (select auth.uid()));
grant select, delete on public.sunday_line_reminders to authenticated;
grant insert (user_id) on public.sunday_line_reminders to authenticated;

-- Saturdays from 11 AM to noon Central. Safe to run again: each person is
-- marked and told in one step.
create or replace function private.send_sunday_line_reminders(p_now timestamptz default now())
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  local_now timestamp := p_now at time zone 'America/Chicago';
  sun date := local_now::date + 1;
  u uuid;
  n integer := 0;
begin
  if extract(dow from local_now) <> 6 or extract(hour from local_now) <> 11 then return 0; end if;
  for u in
    update public.sunday_line_reminders set last_sunday = sun
    where last_sunday is distinct from sun
    returning user_id
  loop
    perform private.notify(u, 'sunday_line');
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function private.send_sunday_line_reminders(timestamptz) from public;
-- 11 AM Central is 16:00 or 17:00 UTC by season; the function picks the right one.
select cron.schedule('sunday-line-saturday', '*/10 16,17 * * 6', 'select private.send_sunday_line_reminders()');
