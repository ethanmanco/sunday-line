-- Roads people add can be driver's roads, and earn rep (plan 130).
--
-- A road is an "added road" when it's on the public map, isn't one of the
-- scored roads already (no road_id), and the site admin said yes to it
-- (reviewed_at). It's also a driver's road when its own score says nothing is
-- against it: the scorer writes the reasons to details.not_drivers, using the
-- data build's rules. The app reads the same three things (lib/addedRoads.ts).

-- rep_events names a road by 12 characters; an added road goes by the first 12 of its spot's ID, as its ratings do.
create or replace function private.added_road_key(p_spot uuid) returns text
language sql immutable set search_path = ''
as $$ select left(replace(p_spot::text, '-', ''), 12) $$;
revoke all on function private.added_road_key(uuid) from public;

create or replace function private.is_added_road(p_spot uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.spots s
    where s.id = p_spot and s.kind = 'road' and s.road_id is null
      and s.public_status = 'approved' and s.reviewed_at is not null
  );
$$;
revoke all on function private.is_added_road(uuid) from public;

create or replace function private.is_added_drivers_road(p_spot uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_added_road(p_spot) and exists (
    select 1 from public.road_scores r
    where r.spot_id = p_spot and r.status = 'done' and r.details -> 'not_drivers' = '[]'::jsonb
  );
$$;
revoke all on function private.is_added_drivers_road(uuid) from public;

-- 10 rep for an added road, 10 more once it's a driver's road. Each is paid once
-- per road, however often it's edited or scored again. Returns what was paid now.
create or replace function private.credit_added_road(p_spot uuid) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  k text := private.added_road_key(p_spot);
  who uuid := (select owner_id from public.spots where id = p_spot);
  paid int := 0;
  n int;
begin
  if who is null or not private.is_added_road(p_spot) then return 0; end if;
  insert into public.rep_events (user_id, road_id, kind, outcome, points)
  values (who, k, 'added', 'confirmed', 10) on conflict do nothing;
  get diagnostics n = row_count;
  paid := paid + 10 * n;
  if private.is_added_drivers_road(p_spot) then
    insert into public.rep_events (user_id, road_id, kind, outcome, points)
    values (who, k, 'added_drivers', 'confirmed', 10) on conflict do nothing;
    get diagnostics n = row_count;
    paid := paid + 10 * n;
  end if;
  return paid;
end;
$$;
revoke all on function private.credit_added_road(uuid) from public;

-- The 50 a day limit is for road checks. Added roads each had the admin's yes.
create or replace function private.rep_today(p_user uuid) returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(points), 0)::int from public.rep_events
  where user_id = p_user and points > 0 and kind not in ('added', 'added_drivers')
    and decided_at >= (date_trunc('day', now() at time zone 'America/Chicago') at time zone 'America/Chicago');
$$;

-- Accuracy and "trusted checker" stay about road checks only.
drop function public.rep_summary(uuid);
create function public.rep_summary(p_user uuid)
returns table (points integer, confirmed integer, dismissed integer, trusted boolean, added integer, drivers integer)
language sql stable security definer set search_path = ''
as $$
  with e as (
    select
      greatest(0, coalesce(sum(points), 0))::int as points,
      (count(*) filter (where outcome = 'confirmed' and kind not in ('added', 'added_drivers')))::int as confirmed,
      (count(*) filter (where outcome = 'dismissed' and kind <> 'rough'))::int as dismissed
    from public.rep_events where user_id = p_user
  ), a as (
    select count(*)::int as added, (count(*) filter (where private.is_added_drivers_road(s.id)))::int as drivers
    from public.spots s where s.owner_id = p_user and private.is_added_road(s.id)
  )
  select e.points, e.confirmed, e.dismissed, e.confirmed >= 5 and e.confirmed * 100 >= 80 * (e.confirmed + e.dismissed),
         a.added, a.drivers
  from e, a;
$$;
revoke all on function public.rep_summary(uuid) from public;
grant execute on function public.rep_summary(uuid) to anon, authenticated;

create or replace function private.spots_notify() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  u uuid;
  paid int := 0;
begin
  if new.public_status = 'approved' and new.reviewed_at is not null
     and (old.public_status <> 'approved' or old.reviewed_at is null) then
    -- The admin said yes. A road with no score, or one from before the driver's road check, gets scored.
    paid := private.credit_added_road(new.id);
    if private.is_added_road(new.id) then
      insert into public.road_scores as r (spot_id, status, requested_by)
      values (new.id, 'queued', null)
      on conflict (spot_id) do update
        set status = 'queued', requested_by = null, requested_at = now(), attempts = 0, note = null, started_at = null
        where r.status = 'done' and r.details -> 'not_drivers' is null;
    end if;
    if old.public_status = 'pending' or paid > 0 then
      perform private.notify(new.owner_id, 'spot_reviewed', null, null, null, new.id, p_title => new.name,
        p_detail => jsonb_build_object('status', 'approved', 'note', new.public_note, 'points', paid,
                                       'drivers', private.is_added_drivers_road(new.id)));
    end if;
  elsif new.public_status = 'rejected' and old.public_status = 'pending' then
    perform private.notify(new.owner_id, 'spot_reviewed', null, null, null, new.id, p_title => new.name,
      p_detail => jsonb_build_object('status', new.public_status, 'note', new.public_note));
  elsif (new.public_status = 'pending' and old.public_status <> 'pending')
     -- It passed the checks and is on the map; the admin's yes is what earns the rep.
     or (new.public_status = 'approved' and new.reviewed_at is null and new.kind = 'road' and new.road_id is null
         and (old.public_status <> 'approved' or old.reviewed_at is not null)) then
    for u in select user_id from private.site_admins loop
      perform private.notify(u, 'admin_spot_review', new.owner_id, null, null, new.id, p_title => new.name,
        p_detail => jsonb_build_object('status', new.public_status));
    end loop;
  end if;
  -- Off the map: the rep goes with it.
  if new.public_status in ('none', 'rejected') and old.public_status in ('approved', 'pending') then
    delete from public.rep_events
    where road_id = private.added_road_key(new.id) and kind in ('added', 'added_drivers');
  end if;
  return null;
end;
$$;

-- Fires for edits too: those can send a road back to review without setting public_status themselves.
drop trigger spots_notify on public.spots;
create trigger spots_notify after update on public.spots
  for each row when (old.public_status is distinct from new.public_status or old.reviewed_at is distinct from new.reviewed_at)
  execute function private.spots_notify();

create or replace function private.spot_deleted() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.rep_events
  where road_id = private.added_road_key(old.id) and kind in ('added', 'added_drivers');
  return null;
end;
$$;
revoke all on function private.spot_deleted() from public;
create trigger spots_deleted after delete on public.spots
  for each row when (old.kind = 'road') execute function private.spot_deleted();

-- A score that arrives after the yes can make it a driver's road.
create or replace function private.road_scores_notify() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  paid int;
begin
  if new.status in ('done', 'failed') and old.status is distinct from new.status then
    perform private.notify(new.requested_by, 'road_scored', null, null, null, new.spot_id,
      p_title => (select name from public.spots where id = new.spot_id),
      p_detail => jsonb_build_object('status', new.status));
    if new.status = 'done' then
      paid := private.credit_added_road(new.spot_id);
      if paid > 0 then
        perform private.notify(s.owner_id, 'spot_reviewed', null, null, null, s.id, p_title => s.name,
          p_detail => jsonb_build_object('status', 'approved', 'points', paid, 'drivers', private.is_added_drivers_road(s.id)))
        from public.spots s where s.id = new.spot_id;
      end if;
    end if;
  end if;
  return null;
end;
$$;

-- Roads the admin already approved: their rep now, and a fresh score that says if they're driver's roads.
select private.credit_added_road(id) from public.spots where private.is_added_road(id);
update public.road_scores set status = 'queued', requested_by = null, requested_at = now(), attempts = 0, started_at = null
where status = 'done' and details -> 'not_drivers' is null and private.is_added_road(spot_id);
