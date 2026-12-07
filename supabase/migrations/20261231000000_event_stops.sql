-- Stops on a meet's route: a regroup point, a second meet spot, food, gas or
-- the finish, each with an optional time. A stop sits after a road on the route
-- (after_road 0 = before the first road). It's either one of the spots the
-- meet spot could be (public, the group's, or the manager's own) or the end of a
-- road on the route ("regroup at the end of the Cherohala"). Members see the
-- stops when they see the location (the same release time), since they say
-- where the drive goes. Event managers set them.

create table public.event_stops (
  event_id uuid not null references public.events (id) on delete cascade,
  position smallint not null check (position between 1 and 10),
  after_road smallint not null check (after_road between 0 and 20),
  purpose text not null check (purpose in ('regroup', 'meet', 'food', 'fuel', 'finish', 'other')),
  at timestamptz,
  note text check (char_length(note) <= 200),
  -- A copy of the place, like event_locations, so a later spot edit doesn't move it.
  spot_id uuid references public.spots (id) on delete set null,
  name text not null check (char_length(name) between 1 and 140),
  kind public.spot_kind,
  category public.spot_category,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  primary key (event_id, position)
);
alter table public.event_stops enable row level security;
create policy "Members see the stops once the location is out" on public.event_stops
  for select to authenticated using (private.event_location_visible(event_id));
grant select on public.event_stops to authenticated;

-- Replace an event's stops (set the route first): [{spot_id | null, after_road,
-- purpose, at | null, note | null}, ...], up to 10. A stop without a spot is the
-- end of road after_road.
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
  delete from public.event_stops where event_id = p_event;
  for st in select v from jsonb_array_elements(coalesce(p_stops, '[]'::jsonb)) as t(v) loop
    n := n + 1;
    after_n := coalesce((st ->> 'after_road')::int, 0);
    spot := nullif(st ->> 'spot_id', '')::uuid;
    if spot is null then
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
revoke all on function public.set_event_stops(uuid, jsonb) from public;
grant execute on function public.set_event_stops(uuid, jsonb) to authenticated;
