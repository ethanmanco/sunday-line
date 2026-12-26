-- The site admin hears when the site gets busy (plan 166). Looked at every five
-- minutes from the hourly visit counts, which hold no one's name, address or
-- location, so nothing new is kept about visitors. The admin's own visits were
-- never counted.
--
-- Busy is 30 visits in the hour so far and at least three times a usual hour
-- (the last seven days' average). After an alert it stays quiet for 12 hours,
-- unless the hour gets twice as busy as the one it told about.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'follow_request', 'new_follower', 'follow_accepted',
  'group_invite', 'join_request', 'join_approved',
  'event_new', 'event_changed', 'event_cancelled', 'event_soon', 'event_location',
  'message', 'mention',
  'road_scored', 'spot_reviewed', 'group_spot_proposed', 'group_spot_accepted',
  'road_check_helped', 'admin_road_check', 'admin_spot_review', 'admin_activity', 'admin_feedback', 'admin_traffic',
  'heads_up_on_road',
  'sunday_line'
));

-- When it told the admin, and about how many visits. Kept apart from the
-- notifications, so clearing those doesn't bring the same alert back.
create table private.traffic_alerts (
  told_at timestamptz primary key,
  visits integer not null
);
alter table private.traffic_alerts enable row level security;

create or replace function private.tell_admin_traffic(p_now timestamptz default now())
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_hour timestamp := date_trunc('hour', p_now at time zone 'America/Chicago');
  v_visits integer;
  v_usual numeric;
  v_from text;
  v_from_visits integer;
begin
  select coalesce(sum(views), 0) into v_visits from private.page_views_hourly
  where hour = v_hour and page in ('visit_guest', 'visit_member');
  if v_visits < 30 then
    return;
  end if;
  select coalesce(sum(views), 0) / 168.0 into v_usual from private.page_views_hourly
  where hour >= v_hour - interval '7 days' and hour < v_hour and page in ('visit_guest', 'visit_member');
  if v_visits < 3 * v_usual then
    return;
  end if;
  if exists (select 1 from private.traffic_alerts
             where told_at > p_now - interval '12 hours' and v_visits < 2 * visits) then
    return;
  end if;
  -- The place that sent the most, if it sent five or more. Many apps hide where
  -- a tap came from, and those count as direct, which says nothing.
  select substr(page, length('visit_from_') + 1), views into v_from, v_from_visits from private.page_views_hourly
  where hour = v_hour and page like 'visit\_from\_%' and page <> 'visit_from_direct' and views >= 5
  order by views desc, page limit 1;
  insert into private.traffic_alerts (told_at, visits) values (p_now, v_visits);
  insert into public.notifications (user_id, kind, detail)
  select user_id, 'admin_traffic', jsonb_build_object(
    'count', v_visits, 'usual', round(v_usual), 'since', to_char(v_hour, 'FMHH12 AM'), 'from', v_from, 'from_visits', v_from_visits)
  from private.site_admins;
end;
$$;
revoke all on function private.tell_admin_traffic(timestamptz) from public;

select cron.schedule('sunday-line-traffic-alert', '*/5 * * * *', 'select private.tell_admin_traffic()');
