-- Where visits come from, and the state pages counted on their own (plan 18.1).
--
-- 1. At the start of a visit the app sends one word for where it came from
-- (google, reddit, direct, ...), from the fixed list below, as the page
-- 'visit_from_<word>'. Never the address, a search, or anything about the
-- visitor: only the daily and hourly totals grow, as for every other count.
-- Like the other 'visit...' counts, these aren't page views, so admin_stats
-- (which leaves out page like 'visit%') needs no change.
--
-- 2. The state pages (/best-driving-roads) were counted as 'other'; now 'state'.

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
    'notifications', 'spots', 'about', 'me', 'join', 'signin', 'state', 'other'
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

-- The site admin's view of it: visits by where they came from, for a period
-- (Central time days), most first, and the first day anything was counted.
create or replace function public.admin_visit_sources(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_site_admin() then
    raise exception 'only the site admin sees site stats' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'since', (select min(day) from private.page_views where page like 'visit\_from\_%'),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'visits', visits) order by visits desc, source)
      from (
        select substr(page, length('visit_from_') + 1) as source, sum(views) as visits
        from private.page_views
        where page like 'visit\_from\_%' and day between p_from and p_to
        group by 1
      ) x
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.admin_visit_sources(date, date) from public;
grant execute on function public.admin_visit_sources(date, date) to authenticated;
