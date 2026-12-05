-- The admin's own road ratings, to check the scores against (plan 14.1).
--
-- The site admin rates roads he knows, 1 to 5, on the parts of the score
-- (Twisty, Speed, Pavement, Flow) and as a driver's road overall. The admin
-- page compares them with the scores, and the pipeline reads them (read-only)
-- to judge scoring changes. Only the site admin can see or change them: no
-- other member's data is involved, and nothing here is shown on the site.

create table public.truth_ratings (
  road_id text primary key check (road_id ~ '^[a-f0-9]{12}$'),
  twisty smallint check (twisty between 1 and 5),
  speed smallint check (speed between 1 and 5),
  pavement smallint check (pavement between 1 and 5),
  flow smallint check (flow between 1 and 5),
  overall smallint check (overall between 1 and 5),
  note text check (char_length(note) <= 500),
  updated_at timestamptz not null default now()
);

alter table public.truth_ratings enable row level security;
create policy "Only the site admin" on public.truth_ratings
  for all to authenticated
  using ((select private.is_site_admin()))
  with check ((select private.is_site_admin()));
grant select, insert, update, delete on public.truth_ratings to authenticated;
