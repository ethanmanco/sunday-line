-- Privacy and security review, December 2026 (plan 19).
--
-- 1. Spam limits: 20 messages a minute and 500 a day per sender; 20 new direct
--    chats a day.
-- 2. A private group that goes public: members who join after the switch don't
--    see what came before it (chat messages, and the locations, routes and stops
--    of meets that had already started). Copies of members' private spots in
--    upcoming meets are dropped, as spot_groups already were.
-- 3. Passwords: the app signs in only with email codes and Google, so no account
--    keeps a password. Otherwise someone could sign up with another person's
--    email and a password, and the password would work once that person signed
--    in with a code (a "pre-account takeover").
-- 4. Sunday's line: signed-out visitors see how many are going, not who.
-- 5. A private profile's public roads show on it only to those who may see it.
-- 6. Changing which road a public road is, or its part of it, goes back to review.
-- 7. The API roles lose table rights they never use (TRUNCATE ignores row security).

-- ---- 1. Spam limits ----

create index if not exists messages_sender_recent on public.messages (sender_id, created_at desc)
  where sender_id is not null;

create or replace function private.message_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.sender_id is null then
    return new;
  end if;
  if (select count(*) from public.messages
      where sender_id = new.sender_id and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Slow down: that''s 20 messages in a minute.' using errcode = '54000';
  end if;
  if (select count(*) from public.messages
      where sender_id = new.sender_id and created_at > now() - interval '1 day') >= 500 then
    raise exception 'That''s 500 messages today. Try again tomorrow.' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke all on function private.message_limits() from public;

drop trigger if exists messages_limits on public.messages;
create trigger messages_limits before insert on public.messages
  for each row execute function private.message_limits();

create or replace function public.start_direct(p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  k text;
  c uuid;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then
    raise exception 'Set up your profile first.' using errcode = '42501';
  end if;
  if p_user = me or not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'Pick someone else.' using errcode = 'P0002';
  end if;
  k := private.direct_key(me, p_user);
  select id into c from public.conversations where direct_key = k;
  if c is not null then
    if private.blocked_between(me, p_user) then
      raise exception 'You can''t message this person.' using errcode = '42501';
    end if;
    update public.conversation_members set pending = false where conversation_id = c and user_id = me and pending;
    return c;
  end if;
  if not private.accepts_messages_from(p_user, me) then
    raise exception 'This person isn''t taking messages from you.' using errcode = '42501';
  end if;
  -- New chats a day (an existing chat above doesn't count).
  if (select count(*) from public.conversations v
      join public.conversation_members m on m.conversation_id = v.id and m.user_id = me
      where v.kind = 'direct' and v.created_at > now() - interval '1 day') >= 20 then
    raise exception 'That''s 20 new chats today. Try again tomorrow.' using errcode = '54000';
  end if;
  insert into public.conversations (kind, direct_key) values ('direct', k) returning id into c;
  insert into public.conversation_members (conversation_id, user_id, pending)
  values (c, me, false), (c, p_user, private.dm_held(p_user, me));
  return c;
end;
$$;

-- ---- 2. A private group that goes public ----

alter table public.groups add column if not exists went_public_at timestamptz;

-- Set by the database only: when the group last went from private to public.
create or replace function private.group_mark_public()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.went_public_at := null;
  elsif old.visibility = 'private' and new.visibility = 'public' then
    new.went_public_at := now();
  else
    new.went_public_at := old.went_public_at;
  end if;
  return new;
end;
$$;
revoke all on function private.group_mark_public() from public;

drop trigger if exists groups_mark_public on public.groups;
create trigger groups_mark_public before insert or update on public.groups
  for each row execute function private.group_mark_public();

-- Whether the caller may see something of the group's from time p_at: not if it
-- came before the group went public and the caller joined after that.
create or replace function private.sees_group_past(p_group uuid, p_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select not (g.went_public_at is not null and p_at < g.went_public_at and m.joined_at > g.went_public_at)
    from public.groups g
    join public.group_members m on m.group_id = g.id and m.user_id = auth.uid()
    where g.id = p_group
  ), true);
$$;
revoke all on function private.sees_group_past(uuid, timestamptz) from public;
grant execute on function private.sees_group_past(uuid, timestamptz) to authenticated;

create or replace function private.message_visible(p_conversation uuid, p_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select v.kind <> 'group' or private.sees_group_past(v.group_id, p_at)
    from public.conversations v where v.id = p_conversation
  ), false);
$$;
revoke all on function private.message_visible(uuid, timestamptz) from public;
grant execute on function private.message_visible(uuid, timestamptz) to authenticated;

drop policy if exists "Read messages in your conversations" on public.messages;
create policy "Read messages in your conversations" on public.messages
  for select to authenticated
  using (private.in_conversation(conversation_id) and private.message_visible(conversation_id, created_at));

create or replace function private.event_location_visible(e uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.events ev
    where ev.id = e and private.is_member(ev.group_id)
      and private.sees_group_past(ev.group_id, ev.starts_at)
      and (
        private.has_perm(ev.group_id, 'events')
        or ev.location_release_minutes is null
        or now() >= ev.starts_at - make_interval(mins => ev.location_release_minutes)
      )
  );
$$;

create or replace function private.group_went_public()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.spot_groups sg using public.spots s
  where s.id = sg.spot_id and sg.group_id = new.id and s.public_status <> 'approved'
    and (s.owner_id is distinct from auth.uid() or private.spot_in_private_group(s.id));
  -- Coming meets: copies of other members' private spots go too.
  delete from public.event_locations l using public.events ev, public.spots s
  where ev.id = l.event_id and ev.group_id = new.id and ev.starts_at > now()
    and s.id = l.spot_id and s.public_status <> 'approved'
    and (s.owner_id is distinct from auth.uid() or private.spot_in_private_group(s.id));
  delete from public.event_stops t using public.events ev, public.spots s
  where ev.id = t.event_id and ev.group_id = new.id and ev.starts_at > now()
    and s.id = t.spot_id and s.public_status <> 'approved'
    and (s.owner_id is distinct from auth.uid() or private.spot_in_private_group(s.id));
  return null;
end;
$$;

-- The chat list: a member who joined after the group went public doesn't get
-- earlier messages as the preview or in the unread count.
create or replace function public.my_conversations()
returns table (
  id uuid, kind public.conversation_kind, group_name text, group_short_id text,
  other_id uuid, other_username text, other_display_name text, other_avatar_path text, other_avatar_preset text,
  last_message_at timestamptz, last_body text, last_has_media boolean, last_sender_id uuid,
  unread bigint, can_send boolean, waiting boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select v.* from public.conversations v
    where (v.kind = 'direct' and exists (
            select 1 from public.conversation_members m
            where m.conversation_id = v.id and m.user_id = auth.uid() and not m.pending))
       or (v.kind = 'group' and exists (
            select 1 from public.group_members gm where gm.group_id = v.group_id and gm.user_id = auth.uid()))
  )
  select
    v.id, v.kind, g.name, g.short_id,
    o.id, o.username, o.display_name, o.avatar_path, o.avatar_preset,
    v.last_message_at, lm.body, lm.media_path is not null, lm.sender_id,
    (select count(*) from public.messages x
      where x.conversation_id = v.id and x.sender_id is distinct from auth.uid()
        and private.message_visible(v.id, x.created_at)
        and x.created_at > coalesce(
          (select r.last_read_at from public.conversation_members r where r.conversation_id = v.id and r.user_id = auth.uid()),
          '-infinity'::timestamptz)),
    private.can_send(v.id),
    coalesce(o.pending, false)
  from mine v
  left join public.groups g on g.id = v.group_id
  left join lateral (
    select p.*, cm.pending from public.conversation_members cm join public.profiles p on p.id = cm.user_id
    where v.kind = 'direct' and cm.conversation_id = v.id and cm.user_id <> auth.uid() limit 1
  ) o on true
  left join lateral (
    select m.body, m.media_path, m.sender_id from public.messages m
    where m.conversation_id = v.id and private.message_visible(v.id, m.created_at)
    order by m.created_at desc limit 1
  ) lm on true
  order by v.last_message_at desc nulls last, v.created_at desc;
$$;

-- ---- 3. No passwords ----

create or replace function private.no_password()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.encrypted_password := '';
  return new;
end;
$$;
revoke all on function private.no_password() from public;

drop trigger if exists users_no_password on auth.users;
create trigger users_no_password before insert or update of encrypted_password on auth.users
  for each row execute function private.no_password();

-- The random ones Supabase made for code sign-ins so far.
update auth.users set encrypted_password = '' where coalesce(encrypted_password, '') <> '';

-- ---- 4. Sunday's line: names only for those signed in ----

create or replace function public.sunday_line_people(p_sunday date, p_area text)
returns table (going integer, me boolean, username text, display_name text, avatar_path text, avatar_preset text)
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
    where auth.uid() is not null
      and not private.blocked_between(auth.uid(), p.id)
      and (not p.is_private or private.can_see_details(p.id))
    order by g.created_at
    limit 12
  )
  select head.going, head.me, shown.username, shown.display_name, shown.avatar_path, shown.avatar_preset
  from head left join shown on true;
$$;

-- ---- 5. A private profile's public roads ----

create or replace function public.profile_spots(p_user uuid)
returns setof public.spots
language sql
stable
security definer
set search_path = ''
as $$
  select s.* from public.spots s
  where s.owner_id = p_user
    and private.can_see_details(p_user)
    and (s.public_status = 'approved' or private.profile_shows_spot(p_user, s.id, s.show_on_profile))
  order by s.created_at desc
  limit 500;
$$;

-- ---- 6. Road changes go back to review ----

create or replace function private.spot_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  reasons text[];
begin
  if old.public_status in ('approved', 'pending')
     and (new.name, new.description, new.category, new.lat, new.lng, new.line,
          new.kind, new.road_id, new.road_region, new.start_frac, new.end_frac)
         is distinct from (old.name, old.description, old.category, old.lat, old.lng, old.line,
          old.kind, old.road_id, old.road_region, old.start_frac, old.end_frac) then
    reasons := private.spot_checks(new);
    new.public_status := case when cardinality(reasons) = 0 then 'approved'::public.spot_public_status else 'pending'::public.spot_public_status end;
    new.public_note := nullif(array_to_string(reasons, '; '), '');
    new.submitted_at := now();
    new.reviewed_at := null;
  end if;
  return new;
end;
$$;

-- ---- 7. Table rights the API never uses ----

revoke truncate, trigger, references, maintain on all tables in schema public from anon, authenticated;
alter default privileges for role postgres in schema public revoke truncate, trigger, references, maintain on tables from anon, authenticated;
