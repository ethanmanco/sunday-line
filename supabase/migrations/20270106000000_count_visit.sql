-- Plan 54: a visit's counts in one call. The first page of a visit used to send
-- four count_view calls (each with its own CORS check), eight requests while the
-- map was loading on a phone. count_visit takes up to four names and counts each
-- through count_view, so the names allowed and the admin rule stay in one place.
create or replace function public.count_visit(p_pages text[], p_road text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p text;
begin
  if p_pages is null or cardinality(p_pages) > 4 then
    return;
  end if;
  for p in select distinct x from unnest(p_pages) as x loop
    perform public.count_view(p, p_road);
  end loop;
end;
$$;
revoke all on function public.count_visit(text[], text) from public;
grant execute on function public.count_visit(text[], text) to anon, authenticated;
