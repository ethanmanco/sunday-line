-- A short note on each car or motorcycle in a garage (plan 13.9): mods, its
-- story, what it's like on a good road. Seen by whoever can see the garage.

alter table public.vehicles add column note text
  check (note is null or char_length(btrim(note)) between 1 and 280);
grant insert (note) on public.vehicles to authenticated;
grant update (note) on public.vehicles to authenticated;
