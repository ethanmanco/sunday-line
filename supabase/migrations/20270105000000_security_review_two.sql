-- Second privacy and security review (plan 45).
--
-- 1. A group's private past stays private per member. went_public_at moves
--    each time a group goes public, so a group switched public, private, and
--    public again let people who joined in the first public stretch read the
--    chat and meet places from before it. Each member now keeps the cutoff
--    from when they joined (sees_from), and that never moves.
-- 2. People who join a group after it went public don't see its earlier meets
--    or who went to them (the chat and meet places were already hidden).
-- 3. Push addresses must belong to a real push service, so the sender can't
--    be pointed at any other site.
-- 4. Delete your account: the profile and everything that hangs off it go
--    with it. Groups you organize pass to the next member (hand_on_group),
--    and a group with nobody left is deleted. Your files are removed by the
--    app first, through the storage API.

-- 1. --------------------------------------------------------------------------
alter table public.group_members add column if not exists sees_from timestamptz;

-- Members who joined after their group went public: the same cutoff as before.
update public.group_members m set sees_from = g.went_public_at
from public.groups g
where g.id = m.group_id and g.went_public_at is not null and m.joined_at > g.went_public_at
  and m.sees_from is null;

-- Set by the database only: on joining a public group that used to be private,
-- the time it went public. Kept as is afterwards.
create or replace function private.member_sees_from()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.sees_from := (select g.went_public_at from public.groups g where g.id = new.group_id and g.visibility = 'public');
  else
    new.sees_from := old.sees_from;
  end if;
  return new;
end;
$$;
revoke all on function private.member_sees_from() from public;

drop trigger if exists group_members_sees_from on public.group_members;
create trigger group_members_sees_from before insert or update on public.group_members
  for each row execute function private.member_sees_from();

create or replace function private.sees_group_past(p_group uuid, p_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select not (m.sees_from is not null and p_at < m.sees_from)
    from public.group_members m
    where m.group_id = p_group and m.user_id = auth.uid()
  ), true);
$$;

-- 2. --------------------------------------------------------------------------
drop policy "Members see their group's events" on public.events;
create policy "Members see their group's events" on public.events
  for select to authenticated
  using (private.is_member(group_id) and private.sees_group_past(group_id, starts_at));

-- Who's going: only for meets you can see.
drop policy "Members see RSVPs" on public.event_rsvps;
create policy "Members see RSVPs" on public.event_rsvps
  for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_rsvps.event_id));

-- 3. --------------------------------------------------------------------------
-- Chrome, Edge, Samsung and others (Google), Firefox (Mozilla), Safari (Apple),
-- and Windows. Anything else is dropped.
delete from public.push_subscriptions
where endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/';
alter table public.push_subscriptions add constraint push_endpoint_known_service check (
  endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
);

-- 4. --------------------------------------------------------------------------
-- The groups whose pictures the app should remove first: ones where you're the
-- only member, which go when you do.
create or replace function public.my_solo_groups()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.group_id from public.group_members m
  where m.user_id = auth.uid()
    and not exists (select 1 from public.group_members o where o.group_id = m.group_id and o.user_id <> m.user_id);
$$;
revoke all on function public.my_solo_groups() from public, anon;
grant execute on function public.my_solo_groups() to authenticated;

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  -- The sign-in record goes, and with it the profile and everything of theirs.
  delete from auth.users where id = me;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
