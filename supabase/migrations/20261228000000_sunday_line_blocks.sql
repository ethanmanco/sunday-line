-- Sunday Line faces skip blocks (plan 13.21).
--
-- Who's in for Sunday showed public members to people they had blocked (and
-- people who had blocked them), unlike every other list of people. Now a block
-- either way hides them, as it does elsewhere. They are still counted: the
-- count names no one.

create or replace function public.sunday_line_people(p_sunday date, p_area text)
returns table (
  going int,
  me boolean,
  username text,
  display_name text,
  avatar_path text,
  avatar_preset text
)
language sql
stable
security definer
set search_path = ''
as $$
  with g as (
    select s.user_id, s.created_at from public.sunday_line_going s
    where s.sunday = p_sunday and s.area = p_area
  ),
  head as (
    select (select count(*)::int from g) as going,
           exists (select 1 from g where g.user_id = auth.uid()) as me
  ),
  shown as (
    select p.username::text, p.display_name::text, p.avatar_path, p.avatar_preset, g.created_at
    from g join public.profiles p on p.id = g.user_id
    where not private.blocked_between(auth.uid(), p.id)
      and (not p.is_private or private.can_see_details(p.id))
    order by g.created_at
    limit 12
  )
  select head.going, head.me, shown.username, shown.display_name, shown.avatar_path, shown.avatar_preset
  from head left join shown on true;
$$;

revoke all on function public.sunday_line_people(date, text) from public;
grant execute on function public.sunday_line_people(date, text) to anon, authenticated;
