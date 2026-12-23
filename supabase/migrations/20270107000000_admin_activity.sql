-- The site admin hears when members join and add things (plan 91). Counts only:
-- no name, no link to who or what, so a private group, a private garage or a
-- private spot never shows. One line per kind of thing, which counts up until
-- it's read and pushes once, like a chat's.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'follow_request', 'new_follower', 'follow_accepted',
  'group_invite', 'join_request', 'join_approved',
  'event_new', 'event_changed', 'event_cancelled', 'event_soon', 'event_location',
  'message', 'mention',
  'road_scored', 'spot_reviewed', 'group_spot_proposed', 'group_spot_accepted',
  'road_check_helped', 'admin_road_check', 'admin_spot_review', 'admin_activity',
  'heads_up_on_road',
  'sunday_line'
));

create unique index notifications_one_unread_activity on public.notifications (user_id, (detail ->> 'what'))
  where kind = 'admin_activity' and read_at is null;

-- One trigger for every table; its argument says what was added.
create or replace function private.tell_admin_activity()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  total bigint;
begin
  -- Telling the admin must never stop someone from joining or saving.
  begin
    execute format('select count(*) from %I.%I', tg_table_schema, tg_table_name) into total;
    insert into public.notifications as n (user_id, kind, detail)
    select a.user_id, 'admin_activity', jsonb_build_object('what', tg_argv[0], 'count', 1, 'total', total)
    from private.site_admins a
    where a.user_id is distinct from auth.uid()
    on conflict (user_id, (detail ->> 'what')) where kind = 'admin_activity' and read_at is null
    do update set
      detail = excluded.detail || jsonb_build_object('count', (n.detail ->> 'count')::int + 1),
      created_at = now();
  exception when others then
    raise warning 'admin activity: %', sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function private.tell_admin_activity() from public;

create trigger profiles_admin_activity after insert on public.profiles
  for each row execute function private.tell_admin_activity('member');
create trigger vehicles_admin_activity after insert on public.vehicles
  for each row execute function private.tell_admin_activity('vehicle');
create trigger groups_admin_activity after insert on public.groups
  for each row execute function private.tell_admin_activity('group');
create trigger events_admin_activity after insert on public.events
  for each row execute function private.tell_admin_activity('event');
create trigger spots_admin_activity after insert on public.spots
  for each row execute function private.tell_admin_activity('spot');
create trigger road_ratings_admin_activity after insert on public.road_ratings
  for each row execute function private.tell_admin_activity('rating');
