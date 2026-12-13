-- Fixes from the December 13 code review: meets that couldn't be deleted, one
-- bad time zone stopping every group's posts, what stays behind when someone
-- leaves a group, spots when a private group goes public, and limits on
-- repeated notifications.

-- ---------------------------------------------------------------------------
-- Deleting an event takes its automatic chat posts with it. They have no
-- sender, so clearing their event broke system_messages_have_an_event and the
-- whole delete failed.
alter table public.messages drop constraint messages_event_id_fkey;
alter table public.messages add constraint messages_event_id_fkey
  foreign key (event_id) references public.events (id) on delete cascade;

-- ---------------------------------------------------------------------------
-- Events: only a real time zone, and one event's trouble never stops the rest.

-- The route being out is said on its own, so a location picked later still is.
alter table public.events add column sent_route_at timestamptz;
update public.events set sent_route_at = sent_location_at where sent_location_at is not null;

create or replace function private.event_before_write()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.timezone is distinct from old.timezone then
    begin
      perform now() at time zone new.timezone;
    exception when others then
      raise exception 'Unknown time zone.' using errcode = '22023';
    end;
  end if;
  if tg_op = 'INSERT' then
    new.sent_reminder_at := null;
    new.sent_day_of_at := null;
    new.sent_location_at := null;
    new.status := 'scheduled';
    new := private.event_mark_passed(new);
    new.sent_route_at := new.sent_location_at;
  elsif new.starts_at is distinct from old.starts_at
     or new.remind_before_minutes is distinct from old.remind_before_minutes
     or new.remind_day_of is distinct from old.remind_day_of
     or new.location_release_minutes is distinct from old.location_release_minutes then
    -- New timing: schedule again, skipping moments already past.
    new.sent_reminder_at := null;
    new.sent_day_of_at := null;
    new.sent_location_at := null;
    new := private.event_mark_passed(new);
    new.sent_route_at := new.sent_location_at;
  end if;
  return new;
end;
$$;

-- The form picks a new event's ID, so trying again after a lost answer finds the
-- event that was made instead of making a second one.
grant insert (id) on public.events to authenticated;

-- The "posts in the group chat" choice covers cancellations and time changes
-- too, as the form says. Putting an event back on is said as well.
create or replace function private.event_after_write()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not new.announce_on_create then return null; end if;
  if tg_op = 'INSERT' then
    perform private.post_event_message(new, format('New event: %s, %s. Open the group''s Events tab to RSVP.', new.title, private.event_when(new)));
  elsif new.status = 'cancelled' and old.status <> 'cancelled' then
    perform private.post_event_message(new, format('Canceled: %s (%s).', new.title, private.event_when(new)));
  elsif new.status = 'scheduled' and old.status = 'cancelled' then
    perform private.post_event_message(new, format('Back on: %s, %s.', new.title, private.event_when(new)));
  elsif new.status = 'scheduled' and new.starts_at is distinct from old.starts_at then
    perform private.post_event_message(new, format('Time change: %s is now %s.', new.title, private.event_when(new)));
  end if;
  return null;
end;
$$;

create or replace function private.run_event_jobs()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  ev public.events%rowtype;
  n int := 0;
begin
  for ev in
    select * from public.events
    where status = 'scheduled' and starts_at > now() - interval '1 hour' and starts_at < now() + interval '15 days'
    for update skip locked
  loop
    begin
      if ev.remind_before_minutes is not null and ev.sent_reminder_at is null
         and now() >= ev.starts_at - make_interval(mins => ev.remind_before_minutes) and now() < ev.starts_at then
        perform private.post_event_message(ev, format('Coming up: %s, %s.', ev.title, private.event_when(ev)));
        update public.events set sent_reminder_at = now() where id = ev.id;
        n := n + 1;
      end if;
      if ev.remind_day_of and ev.sent_day_of_at is null
         and now() >= private.event_day_of_at(ev) and now() < ev.starts_at then
        perform private.post_event_message(ev, format('Today: %s, %s.', ev.title, private.event_when(ev)));
        update public.events set sent_day_of_at = now() where id = ev.id;
        n := n + 1;
      end if;
      -- Only once there's something to see: a spot picked after the release time
      -- is announced on the next run, not before it exists. A route with no spot
      -- yet is posted as the route; the spot still gets its own post (and the
      -- notice to everyone going, events_notify) when it's picked.
      if ev.location_release_minutes is not null and ev.sent_location_at is null
         and now() >= ev.starts_at - make_interval(mins => ev.location_release_minutes) then
        if exists (select 1 from public.event_locations l where l.event_id = ev.id) then
          perform private.post_event_message(ev, format('The location for %s is out. Open the event to see it.', ev.title));
          update public.events set sent_location_at = now(), sent_route_at = now() where id = ev.id;
          n := n + 1;
        elsif ev.sent_route_at is null
          and (exists (select 1 from public.event_roads r where r.event_id = ev.id)
            or exists (select 1 from public.event_stops s where s.event_id = ev.id)) then
          perform private.post_event_message(ev, format('The route for %s is out. Open the event to see it.', ev.title));
          update public.events set sent_route_at = now() where id = ev.id;
          n := n + 1;
        end if;
      end if;
    exception when others then
      raise warning 'Event % skipped: %', ev.id, sqlerrm;
    end;
  end loop;
  return n;
end;
$$;

-- RSVPs only count while you're in the group.
create or replace function private.events_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  u uuid;
  kind text;
begin
  if tg_op = 'INSERT' then
    if new.status = 'scheduled' then
      for u in select user_id from public.group_members where group_id = new.group_id loop
        perform private.notify(u, 'event_new', new.created_by, new.group_id, new.id, p_title => new.title,
          p_detail => jsonb_build_object('starts_at', new.starts_at));
      end loop;
    end if;
    return null;
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    for u in select user_id from public.group_members where group_id = new.group_id loop
      perform private.notify(u, 'event_cancelled', null, new.group_id, new.id, p_title => new.title);
    end loop;
    return null;
  end if;
  kind := case
    when new.starts_at <> old.starts_at then 'event_changed'
    when new.sent_location_at is not null and old.sent_location_at is null then 'event_location'
    when new.sent_reminder_at is not null and old.sent_reminder_at is null and new.starts_at > now() then 'event_soon'
  end;
  if kind is not null and new.status = 'scheduled' then
    for u in
      select r.user_id from public.event_rsvps r
      join public.group_members m on m.group_id = new.group_id and m.user_id = r.user_id
      where r.event_id = new.id and r.status in ('going', 'maybe')
    loop
      perform private.notify(u, kind, null, new.group_id, new.id, p_title => new.title,
        p_detail => jsonb_build_object('starts_at', new.starts_at));
    end loop;
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Stops keep their saved place: {"kept": <position>} means "still where stop
-- <position> was", copied as it is. So a manager can edit a meet that uses
-- another manager's own spot, or one deleted since, without moving it.
create or replace function public.set_event_stops(p_event uuid, p_stops jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  ev public.events%rowtype;
  st jsonb;
  n int := 0;
  s public.spots%rowtype;
  rd public.event_roads%rowtype;
  was public.event_stops[];
  k public.event_stops%rowtype;
  after_n int;
  spot uuid;
begin
  select * into ev from public.events where id = p_event;
  if ev.id is null or not private.has_perm(ev.group_id, 'events') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_stops, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_stops, '[]'::jsonb)) > 10 then
    raise exception 'A meet holds up to 10 stops.' using errcode = '23514';
  end if;
  select array_agg(e) into was from public.event_stops e where e.event_id = p_event;
  delete from public.event_stops where event_id = p_event;
  for st in select v from jsonb_array_elements(coalesce(p_stops, '[]'::jsonb)) as t(v) loop
    n := n + 1;
    after_n := coalesce((st ->> 'after_road')::int, 0);
    spot := nullif(st ->> 'spot_id', '')::uuid;
    -- A place saved on this meet before, unless another spot was picked since.
    select e.* into k from unnest(was) as e
    where e.position = (st ->> 'kept')::int and e.kind is not null and e.spot_id is not distinct from spot;
    if found then
      insert into public.event_stops (event_id, position, after_road, purpose, at, note, spot_id, name, kind, category, lat, lng)
      values (p_event, n, after_n, st ->> 'purpose', (st ->> 'at')::timestamptz, nullif(btrim(st ->> 'note'), ''),
              k.spot_id, k.name, k.kind, k.category, k.lat, k.lng);
    elsif spot is null then
      select * into rd from public.event_roads where event_id = p_event and position = after_n;
      if rd.event_id is null then
        raise exception 'A regroup point needs a road on the route to sit at the end of.' using errcode = '23514';
      end if;
      insert into public.event_stops (event_id, position, after_road, purpose, at, note, spot_id, name, kind, category, lat, lng)
      values (p_event, n, after_n, st ->> 'purpose', (st ->> 'at')::timestamptz, nullif(btrim(st ->> 'note'), ''),
              null, left('End of ' || rd.name, 140), null, null, rd.to_lat, rd.to_lng);
    else
      select * into s from public.spots where id = spot;
      -- The same rules as the meet spot (set_event_location).
      if s.id is null or not coalesce(
        s.public_status = 'approved'
        or exists (select 1 from public.spot_groups sg where sg.spot_id = s.id and sg.group_id = ev.group_id and sg.status = 'accepted')
        or s.owner_id = auth.uid(),
        false
      ) then
        raise exception 'Pick a public spot, one of this group''s spots, or one of yours.' using errcode = '42501';
      end if;
      if (select g.visibility from public.groups g where g.id = ev.group_id) = 'public'
         and s.public_status is distinct from 'approved' and private.spot_in_private_group(s.id) then
        raise exception 'A spot in a private group can''t be a public group''s stop.' using errcode = '23514';
      end if;
      insert into public.event_stops (event_id, position, after_road, purpose, at, note, spot_id, name, kind, category, lat, lng)
      values (p_event, n, after_n, st ->> 'purpose', (st ->> 'at')::timestamptz, nullif(btrim(st ->> 'note'), ''),
              s.id, left(s.name, 140), s.kind, s.category, s.lat, s.lng);
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Leaving a group, or being removed: your RSVPs to its coming events go, and
-- from a private group so do your spots (they were shared with people you were
-- in a group with). Spots on the public map stay. A group left with no
-- organizer (the account is gone) passes to its longest-serving moderator, then
-- member; with nobody left it's deleted.
create or replace function private.hand_on_group(p_group uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  heir uuid;
begin
  loop
    if exists (select 1 from public.group_members where group_id = p_group and role = 'organizer') then return; end if;
    select user_id into heir from public.group_members
    where group_id = p_group
    order by (role = 'moderator') desc, joined_at, user_id limit 1;
    if not found then
      delete from public.groups where id = p_group;
      return;
    end if;
    -- Nobody updated: they left at the same moment, so pick again.
    update public.group_members set role = 'organizer', permissions = '{}'
    where group_id = p_group and user_id = heir;
  end loop;
end;
$$;
revoke all on function private.hand_on_group(uuid) from public;

create or replace function private.member_left()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  vis public.group_visibility;
begin
  select visibility into vis from public.groups where id = old.group_id;
  -- The whole group is being deleted: nothing to tidy.
  if not found then return null; end if;
  delete from public.event_rsvps r using public.events e
  where e.id = r.event_id and e.group_id = old.group_id and r.user_id = old.user_id and e.starts_at > now();
  if vis = 'private' then
    delete from public.spot_groups sg using public.spots s
    where s.id = sg.spot_id and sg.group_id = old.group_id and s.owner_id = old.user_id
      and s.public_status <> 'approved';
  end if;
  perform private.hand_on_group(old.group_id);
  return null;
end;
$$;
revoke all on function private.member_left() from public;
create trigger group_members_left after delete on public.group_members
  for each row execute function private.member_left();

-- The same for what people who already left have behind.
delete from public.event_rsvps r using public.events e
where e.id = r.event_id and e.starts_at > now()
  and not exists (select 1 from public.group_members m where m.group_id = e.group_id and m.user_id = r.user_id);
delete from public.spot_groups sg using public.spots s, public.groups g
where s.id = sg.spot_id and g.id = sg.group_id and g.visibility = 'private' and s.public_status <> 'approved'
  and not exists (select 1 from public.group_members m where m.group_id = sg.group_id and m.user_id = s.owner_id);

-- Groups that lost their organizer before this: only ones that still have members.
select private.hand_on_group(g.id) from public.groups g
where exists (select 1 from public.group_members m where m.group_id = g.id)
  and not exists (select 1 from public.group_members m where m.group_id = g.id and m.role = 'organizer');

-- Removed means removed: an old invite link or an open door doesn't let them
-- back in. A direct invite or an approved request does, and clears this.
-- Tied to the account, so deleting and remaking a profile doesn't clear it.
create table private.group_removals (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  removed_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
alter table private.group_removals enable row level security;

create or replace function private.refuse_removed(p_group uuid, p_user uuid)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if exists (select 1 from private.group_removals where group_id = p_group and user_id = p_user) then
    raise exception 'You were removed from this group. Ask one of its managers to invite you.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.refuse_removed(uuid, uuid) from public;

create or replace function private.member_joined()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from private.group_removals where group_id = new.group_id and user_id = new.user_id;
  return null;
end;
$$;
revoke all on function private.member_joined() from public;
create trigger group_members_joined after insert on public.group_members
  for each row execute function private.member_joined();

create or replace function public.remove_member(p_group uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  mine public.group_role := private.group_role(p_group);
  theirs public.group_role;
begin
  select role into theirs from public.group_members where group_id = p_group and user_id = p_user;
  if theirs is null then
    raise exception 'Not a member.' using errcode = 'P0002';
  end if;
  if mine is null or theirs = 'organizer' or p_user = auth.uid() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if not coalesce(mine = 'organizer' or (theirs = 'member' and private.has_perm(p_group, 'remove')), false) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  delete from public.group_members where group_id = p_group and user_id = p_user;
  insert into private.group_removals (group_id, user_id) values (p_group, p_user)
  on conflict (group_id, user_id) do update set removed_at = now();
end;
$$;

create or replace function public.join_group(p_group uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then
    raise exception 'Set up your profile first.' using errcode = '42501';
  end if;
  if private.is_member(p_group) then return; end if;
  if not exists (select 1 from public.groups where id = p_group and visibility = 'public' and join_policy = 'open') then
    raise exception 'This group needs an invite or approval.' using errcode = '42501';
  end if;
  perform private.refuse_removed(p_group, me);
  insert into public.group_members (group_id, user_id) values (p_group, me);
  delete from public.join_requests where group_id = p_group and user_id = me;
end;
$$;

create or replace function public.redeem_invite(p_token text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  inv public.group_invites%rowtype;
  sid text;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then
    raise exception 'Set up your profile first.' using errcode = '42501';
  end if;
  -- Lock the invite so its use limit holds when several people join at once.
  select i.* into inv
  from private.invite_tokens t join public.group_invites i on i.id = t.invite_id
  where t.token_hash = extensions.digest(p_token, 'sha256')
  for update of i;
  if inv.id is null then
    raise exception 'This invite link doesn''t work.' using errcode = 'P0002';
  end if;
  select short_id into sid from public.groups where id = inv.group_id;
  if exists (select 1 from public.group_members where group_id = inv.group_id and user_id = me) then
    return sid;
  end if;
  if inv.revoked_at is not null or (inv.expires_at is not null and inv.expires_at <= now())
     or (inv.max_uses is not null and inv.use_count >= inv.max_uses) then
    raise exception 'This invite link has expired.' using errcode = '42501';
  end if;
  perform private.refuse_removed(inv.group_id, me);
  insert into public.group_members (group_id, user_id) values (inv.group_id, me);
  update public.group_invites set use_count = use_count + 1 where id = inv.id;
  delete from public.join_requests where group_id = inv.group_id and user_id = me;
  return sid;
end;
$$;

-- A link that no longer works says nothing about a private group.
create or replace function public.invite_preview(p_token text)
returns table (group_name text, short_id text, visibility public.group_visibility, member_count bigint, usable boolean)
language sql stable security definer set search_path = ''
as $$
  with found as (
    select g.id, g.name, g.short_id, g.visibility,
           (i.revoked_at is null and (i.expires_at is null or i.expires_at > now())
            and (i.max_uses is null or i.use_count < i.max_uses)) as usable
    from private.invite_tokens t
    join public.group_invites i on i.id = t.invite_id
    join public.groups g on g.id = i.group_id
    where t.token_hash = extensions.digest(p_token, 'sha256')
  )
  select f.name, f.short_id, f.visibility,
         (select count(*) from public.group_members m where m.group_id = f.id), f.usable
  from found f
  where f.usable or f.visibility = 'public' or private.is_member(f.id);
$$;

-- ---------------------------------------------------------------------------
-- A private group going public: spots other people shared while it was private
-- come off it, and so does any spot that's also in another private group. Their
-- owners can add them again. Spots on the public map stay.
create or replace function private.group_went_public()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.spot_groups sg using public.spots s
  where s.id = sg.spot_id and sg.group_id = new.id and s.public_status <> 'approved'
    and (s.owner_id is distinct from auth.uid() or private.spot_in_private_group(s.id));
  return null;
end;
$$;
revoke all on function private.group_went_public() from public;
create trigger groups_went_public after update of visibility on public.groups
  for each row when (old.visibility = 'private' and new.visibility = 'public')
  execute function private.group_went_public();

-- ---------------------------------------------------------------------------
-- Saved road lines: checked when saved, and one that can't be read never stops
-- someone else's heads-up.
create or replace function private.line_ok(p_line text)
returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  ok boolean;
begin
  select count(*) between 2 and 5000
         and bool_and(d.lat between -90 and 90 and d.lng between -180 and 180)
  into ok from private.decode_line(p_line) d;
  return coalesce(ok, false);
exception when others then
  return false;
end;
$$;
revoke all on function private.line_ok(text) from public;

create or replace function private.spot_line_check()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.line is not null and (tg_op = 'INSERT' or new.line is distinct from old.line) and not private.line_ok(new.line) then
    raise exception 'That road''s line can''t be read.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.spot_line_check() from public;
create trigger spots_line_readable before insert or update of line on public.spots
  for each row execute function private.spot_line_check();

create or replace function private.near_line(p_line text, p_lng double precision, p_lat double precision, p_meters double precision)
returns boolean
language plpgsql immutable set search_path = ''
as $$
begin
  return coalesce(private.meters_to_line(p_line, p_lng, p_lat) <= p_meters, false);
exception when others then
  return false;
end;
$$;
revoke all on function private.near_line(text, double precision, double precision, double precision) from public;

create or replace function private.heads_up_alerts()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  s record;
begin
  for s in
    select distinct on (sp.owner_id) sp.owner_id, sp.id, sp.name
    from public.spots sp
    where sp.kind = 'road' and sp.line is not null
      and sp.owner_id is distinct from new.created_by
      -- Roads that could be near (spot points sit on their road): within about 60 miles.
      and abs(sp.lat - new.lat) < 1 and abs(sp.lng - new.lng) < 1.2
      and private.near_line(sp.line, new.lng, new.lat, 250)
    order by sp.owner_id, sp.created_at
  loop
    perform private.notify(s.owner_id, 'heads_up_on_road', null, p_spot => s.id, p_title => s.name,
      p_detail => jsonb_build_object('kind', new.kind));
  end loop;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- A block also stops new words in old direct messages.
create or replace function private.blocked_in(c uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.conversations v
    join public.conversation_members m on m.conversation_id = v.id and m.user_id <> auth.uid()
    where v.id = c and v.kind = 'direct' and private.blocked_between(m.user_id, auth.uid())
  );
$$;
revoke all on function private.blocked_in(uuid) from public;
grant execute on function private.blocked_in(uuid) to authenticated;
drop policy "Edit your own messages" on public.messages;
create policy "Edit your own messages" on public.messages
  for update to authenticated
  using (sender_id = (select auth.uid()))
  with check (sender_id = (select auth.uid()) and not private.blocked_in(conversation_id));

-- ---------------------------------------------------------------------------
-- The same person can set off the same kind of notification 3 times a day, not
-- hundreds (follow and unfollow, ask and withdraw, invite and decline).
create table private.notify_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  actor_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  -- The group it's about, or the all-zero ID for none.
  about uuid not null,
  since timestamptz not null default now(),
  n int not null default 1,
  primary key (user_id, actor_id, kind, about)
);
create index notify_log_actor on private.notify_log (actor_id, kind);
alter table private.notify_log enable row level security;

create or replace function private.notify(
  p_user uuid, p_kind text, p_actor uuid default null, p_group uuid default null, p_event uuid default null,
  p_spot uuid default null, p_road text default null, p_title text default null, p_detail jsonb default '{}'::jsonb
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  times int;
begin
  if p_user is null or p_user = p_actor then return; end if;
  if private.blocked_between(p_user, p_actor) then return; end if;
  if p_actor is not null and p_kind in ('follow_request', 'new_follower', 'join_request', 'group_invite') then
    insert into private.notify_log as l (user_id, actor_id, kind, about)
    values (p_user, p_actor, p_kind, coalesce(p_group, '00000000-0000-0000-0000-000000000000'))
    on conflict (user_id, actor_id, kind, about) do update set
      n = case when l.since < now() - interval '1 day' then 1 else l.n + 1 end,
      since = case when l.since < now() - interval '1 day' then now() else l.since end
    returning l.n into times;
    if times > 3 then return; end if;
  end if;
  insert into public.notifications (user_id, kind, actor_id, group_id, event_id, spot_id, road_id, title, detail)
  values (p_user, p_kind, p_actor, p_group, p_event, p_spot, p_road, p_title, coalesce(p_detail, '{}'));
end;
$$;

-- A request withdrawn or answered leaves every approver's list.
create or replace function private.join_request_gone()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.notifications
  where kind = 'join_request' and group_id = old.group_id and actor_id = old.user_id and read_at is null;
  return null;
end;
$$;
revoke all on function private.join_request_gone() from public;
create trigger join_requests_gone after delete on public.join_requests
  for each row execute function private.join_request_gone();

-- 50 invites a day, counting the ones already answered.
create or replace function public.invite_to_group(p_group uuid, p_username text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  them uuid;
  gname text;
begin
  if not private.has_perm(p_group, 'invites') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select id into them from public.profiles where username = lower(btrim(p_username));
  -- A block looks the same as "no such member", so it can't be probed.
  if them is null or private.blocked_between(me, them) then
    raise exception 'No member with that username.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.group_members where group_id = p_group and user_id = them) then
    raise exception 'They''re already in the group.' using errcode = '23505';
  end if;
  if exists (select 1 from public.group_member_invites where group_id = p_group and user_id = them) then return; end if;
  if (select count(*) from public.group_member_invites where invited_by = me and created_at > now() - interval '1 day') >= 50
     or (select coalesce(sum(n), 0) from private.notify_log
         where actor_id = me and kind = 'group_invite' and since > now() - interval '1 day') >= 50 then
    raise exception 'That''s the limit for today.' using errcode = '54000';
  end if;
  insert into public.group_member_invites (group_id, user_id, invited_by) values (p_group, them, me);
  select name into gname from public.groups where id = p_group;
  perform private.notify(them, 'group_invite', me, p_group, p_title => gname);
end;
$$;

-- ---------------------------------------------------------------------------
-- Per-person limits these two were missing.
create or replace function private.sunday_area_limit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- In for this one already (another tab or device): the table's own rule answers, and the app treats it as done.
  if exists (select 1 from public.sunday_line_going where user_id = new.user_id and sunday = new.sunday and area = new.area) then
    return new;
  end if;
  if (select count(*) from public.sunday_line_going where user_id = new.user_id and sunday = new.sunday) >= 3 then
    raise exception 'Limit: 3 areas a Sunday.' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke all on function private.sunday_area_limit() from public;
create trigger sunday_line_going_limit before insert on public.sunday_line_going
  for each row execute function private.sunday_area_limit();

create or replace function private.chat_photo_room()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select count(*) < 500 and count(*) filter (where created_at > now() - interval '1 day') < 50
  from storage.objects where bucket_id = 'message-media' and owner_id = auth.uid()::text;
$$;
revoke all on function private.chat_photo_room() from public;
grant execute on function private.chat_photo_room() to authenticated;
drop policy "Send chat photos where you can post" on storage.objects;
create policy "Send chat photos where you can post" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'message-media'
    and split_part(name, '/', 2) like ((select auth.uid())::text || '-%')
    and private.can_send_path(name)
    and private.chat_photo_room()
  );

-- ---------------------------------------------------------------------------
-- Roads scored on request saved the drive model's per-section sums, which the
-- scorer no longer returns: modeled speeds are a scoring tool only.
update public.road_scores set details = details - 'bins' where details ? 'bins';
