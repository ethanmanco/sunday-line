-- This Sunday's line (plan 12.0): who's in for the week's line in a square of
-- the map. The line itself is picked on the device from the public road data;
-- the database only keeps "I'm in" for a Sunday and a square ("32_-94"), never
-- where anyone is.

create table public.sunday_line_going (
  sunday date not null check (extract(dow from sunday) = 0),
  area text not null check (area ~ '^-?[0-9]{1,2}_-?[0-9]{1,3}$'),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (sunday, area, user_id)
);
create index sunday_line_going_user on public.sunday_line_going (user_id);

alter table public.sunday_line_going enable row level security;

-- Your own rows only; everyone else's come through sunday_line_people.
create policy "See your own" on public.sunday_line_going
  for select to authenticated using (user_id = (select auth.uid()));
-- Only for this Sunday or the next (a day of slack for time zones), and as yourself.
create policy "Say you're in" on public.sunday_line_going
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and sunday between current_date - 1 and current_date + 8
  );
create policy "Take it back" on public.sunday_line_going
  for delete to authenticated using (user_id = (select auth.uid()));

grant select, delete on public.sunday_line_going to authenticated;
grant insert (sunday, area, user_id) on public.sunday_line_going to authenticated;

-- How many are in, whether you are, and up to 12 of them to show. Someone
-- with a private profile is counted but only shown to people who can see
-- their details (themselves and approved followers).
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
    where not p.is_private or private.can_see_details(p.id)
    order by g.created_at
    limit 12
  )
  select head.going, head.me, shown.username, shown.display_name, shown.avatar_path, shown.avatar_preset
  from head left join shown on true;
$$;

revoke all on function public.sunday_line_people(date, text) from public;
grant execute on function public.sunday_line_people(date, text) to anon, authenticated;
