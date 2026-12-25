-- Plan 141: how often the good weekend card is opened, as one more daily total
-- ('weekend'). Nothing else in count_view changes.

create or replace function public.count_view(p_page text, p_road text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'America/Chicago')::date;
  v_hour timestamp := date_trunc('hour', now() at time zone 'America/Chicago');
begin
  if p_page is null or p_page not in (
    'visit_guest', 'visit_member', 'visitor_new', 'visitor_return',
    'visit_from_google', 'visit_from_bing', 'visit_from_duckduckgo', 'visit_from_other_search',
    'visit_from_ai', 'visit_from_reddit', 'visit_from_facebook', 'visit_from_instagram',
    'visit_from_x', 'visit_from_youtube', 'visit_from_other_site', 'visit_from_direct',
    'map', 'road', 'group', 'groups', 'event', 'profile', 'people', 'messages',
    'notifications', 'spots', 'about', 'me', 'join', 'signin', 'state', 'other', 'sky', 'weekend'
  ) then
    return;
  end if;
  if auth.uid() is not null and private.is_site_admin() then
    return;
  end if;
  insert into private.page_views (day, page, views) values (today, p_page, 1)
  on conflict (day, page) do update set views = private.page_views.views + 1;
  insert into private.page_views_hourly (hour, page, views) values (v_hour, p_page, 1)
  on conflict (hour, page) do update set views = private.page_views_hourly.views + 1;
  if p_page = 'road' and p_road ~ '^[a-f0-9]{12}$' then
    insert into private.road_views (day, road_id, views) values (today, p_road, 1)
    on conflict (day, road_id) do update set views = private.road_views.views + 1;
  end if;
end;
$$;
revoke all on function public.count_view(text, text) from public;
grant execute on function public.count_view(text, text) to anon, authenticated;
