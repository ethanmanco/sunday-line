-- Privacy fixes from the code review (plan 13.15).

-- 1. Road photos (13.13) were stored in a folder named after the photographer's
-- account, and a photo's address is public, so it named private members too.
-- Files now go in one shared folder under a random name, and only the
-- photographer can see or remove their own file entries.
drop policy "Road photos are public" on storage.objects;
drop policy "Upload road photos to your own folder" on storage.objects;
drop policy "Remove your own road photos" on storage.objects;

create or replace function private.my_road_photo_files()
returns int
language sql stable security definer set search_path = ''
as $$
  select count(*)::int from storage.objects where bucket_id = 'road-photos' and owner_id = auth.uid()::text;
$$;
revoke all on function private.my_road_photo_files() from public;
grant execute on function private.my_road_photo_files() to authenticated;

create policy "Upload road photos" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'road-photos'
    and name ~ '^road/[0-9a-f-]{36}\.(webp|jpg)$'
    and private.my_road_photo_files() < 300
  );
-- The bucket is public, so anyone can open a photo by its address; listing the
-- files is only for the photographer's own.
create policy "See your own road photo files" on storage.objects
  for select to authenticated using (bucket_id = 'road-photos' and owner_id = (select auth.uid())::text);
create policy "Remove your own road photo files" on storage.objects
  for delete to authenticated using (bucket_id = 'road-photos' and owner_id = (select auth.uid())::text);

alter table public.road_photos drop constraint road_photo_in_own_folder;
alter table public.road_photos add constraint road_photo_path check (path ~ '^road/[0-9a-f-]{36}\.(webp|jpg)$');

-- A photo row has to point at a file its photographer uploaded.
create or replace function private.road_photo_limits()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from storage.objects
                 where bucket_id = 'road-photos' and name = new.path and owner_id = new.user_id::text) then
    raise exception 'Upload the photo first.' using errcode = '42501';
  end if;
  if (select count(*) from public.road_photos where user_id = new.user_id and road_id = new.road_id) >= 6 then
    raise exception 'Limit: 6 photos of one road.' using errcode = '23514';
  end if;
  if (select count(*) from public.road_photos where user_id = new.user_id and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Limit: 30 road photos a day.' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- 2. Held chats: switching to a public profile (or accepting a follow)
-- released a chat before checking for a block, so messages from someone you
-- had blocked showed up. The block is now checked first.
create or replace function private.release_held(recipient uuid, sender uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  conv uuid;
  n int;
begin
  if private.blocked_between(recipient, sender) then return; end if;
  update public.conversation_members m set pending = false
  from public.conversations c
  where c.direct_key = private.direct_key(recipient, sender) and m.conversation_id = c.id
    and m.user_id = recipient and m.pending
  returning c.id into conv;
  if conv is null then return; end if;
  select count(*) into n from public.messages where conversation_id = conv and sender_id = sender;
  if n = 0 then return; end if;
  insert into public.notifications (user_id, kind, actor_id, conversation_id, detail)
  values (recipient, 'message', sender, conv, jsonb_build_object('count', n))
  on conflict (user_id, conversation_id) where kind = 'message' and read_at is null
  do update set actor_id = excluded.actor_id, created_at = now(), detail = excluded.detail;
end;
$$;
revoke all on function private.release_held(uuid, uuid) from public;

-- 3. Who asked for a road's score could name a private group's member when
-- the road is also on the public map. That column is no longer readable.
revoke select on public.road_scores from anon, authenticated;
grant select (spot_id, status, requested_at, started_at, scored_at, attempts, scores, details, note)
  on public.road_scores to anon, authenticated;

-- 4. Who added a spot to a public group showed who's in the group, which
-- only members see (11.96). That column is no longer readable.
revoke select on public.spot_groups from anon, authenticated;
grant select (spot_id, group_id, status, created_at) on public.spot_groups to anon, authenticated;

-- 5. When a member accepted the terms or last changed their profile isn't
-- anyone else's business.
revoke select (terms_accepted_at, updated_at) on public.profiles from authenticated;

-- 6. "I'm in" for past Sundays isn't kept: a week by week record of where
-- someone drives is more than the line needs.
select cron.schedule('sunday-line-going-sweep', '20 6 * * 2',
  $$delete from public.sunday_line_going where sunday < current_date - 7$$);
