-- Road photos (plan 13.13): members add photos of a road; everyone sees them
-- on the road. Photos are redrawn in the browser before upload, which drops
-- the GPS spot phones store in them. The photographer is named only to
-- people who can see their profile, like reviews (11.84). Only the
-- photographer can remove a photo.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('road-photos', 'road-photos', true, 5242880, array['image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Road photos are public" on storage.objects
  for select to anon, authenticated using (bucket_id = 'road-photos');
create policy "Upload road photos to your own folder" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'road-photos'
    and split_part(name, '/', 1) = (select auth.uid())::text
    and private.my_file_count('road-photos') < 300
  );
create policy "Remove your own road photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'road-photos' and split_part(name, '/', 1) = (select auth.uid())::text);

create table public.road_photos (
  id uuid primary key default gen_random_uuid(),
  road_id text not null check (road_id ~ '^[a-f0-9]{12}$'),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  path text not null unique,
  caption text check (caption is null or char_length(btrim(caption)) between 1 and 140),
  created_at timestamptz not null default now(),
  constraint road_photo_in_own_folder check (path ~ ('^' || user_id::text || '/road-[0-9a-f-]{36}\.(webp|jpg)$'))
);
create index road_photos_road on public.road_photos (road_id, created_at desc);
create index road_photos_user on public.road_photos (user_id, created_at);

alter table public.road_photos enable row level security;
-- Rows are read through road_photos() below, which leaves out private members' names.
create policy "See your own road photos" on public.road_photos
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Add your own road photos" on public.road_photos
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Remove your own road photos" on public.road_photos
  for delete to authenticated using (user_id = (select auth.uid()));
grant select, delete on public.road_photos to authenticated;
grant insert (road_id, path, caption) on public.road_photos to authenticated;

-- Up to 6 photos of one road and 30 a day per member.
create or replace function private.road_photo_limits()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select count(*) from public.road_photos where user_id = new.user_id and road_id = new.road_id) >= 6 then
    raise exception 'Limit: 6 photos of one road.' using errcode = '23514';
  end if;
  if (select count(*) from public.road_photos where user_id = new.user_id and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Limit: 30 road photos a day.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.road_photo_limits() from public;
create trigger road_photos_limits before insert on public.road_photos
  for each row execute function private.road_photo_limits();

-- A road's photos, newest first. Named only to people who can see the
-- photographer's details, and hidden between people who blocked each other,
-- like reviews (road_reviews).
create or replace function public.road_photos(p_road text, p_limit int default 24)
returns table (id uuid, path text, caption text, created_at timestamptz, mine boolean, username text, display_name text)
language sql stable security definer set search_path = ''
as $$
  select ph.id, ph.path, ph.caption, ph.created_at,
         ph.user_id = auth.uid(),
         case when s.shown then p.username end,
         case when s.shown then p.display_name end
  from public.road_photos ph
  join public.profiles p on p.id = ph.user_id
  cross join lateral (select private.can_see_details(ph.user_id) or ph.user_id = auth.uid() as shown) s
  where ph.road_id = p_road
    and not private.blocked_between(auth.uid(), ph.user_id)
  order by ph.created_at desc
  limit least(greatest(coalesce(p_limit, 24), 1), 60);
$$;
revoke all on function public.road_photos(text, int) from public;
grant execute on function public.road_photos(text, int) to anon, authenticated;
