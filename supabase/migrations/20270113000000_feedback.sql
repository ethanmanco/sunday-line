-- Feedback and bug reports (plan 162). Anyone can send one, signed in or not.
-- The site admin gets a notification for each, and the site stats page keeps
-- the history.
--
-- Kept with it: the kind of page it was sent from (and the road, on a road
-- page), the kind of device and browser, and who sent it if they were signed
-- in. Never a group, chat, spot or invite, an address, or a location. The app
-- says so on the form.

-- ---- What was sent (private schema: not reachable through the API) ----
create table private.feedback (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('bug', 'idea', 'other')),
  body text not null check (char_length(body) >= 3 and char_length(body) <= 2000),
  user_id uuid references public.profiles (id) on delete cascade,
  page text check (page ~ '^[a-z]{1,20}$'),
  road_id text check (road_id ~ '^[a-f0-9]{12}$'),
  device text check (char_length(device) <= 80),
  created_at timestamptz not null default now(),
  done_at timestamptz
);
alter table private.feedback enable row level security;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'follow_request', 'new_follower', 'follow_accepted',
  'group_invite', 'join_request', 'join_approved',
  'event_new', 'event_changed', 'event_cancelled', 'event_soon', 'event_location',
  'message', 'mention',
  'road_scored', 'spot_reviewed', 'group_spot_proposed', 'group_spot_accepted',
  'road_check_helped', 'admin_road_check', 'admin_spot_review', 'admin_activity', 'admin_feedback',
  'heads_up_on_road',
  'sunday_line'
));

-- ---- Sending ----
create or replace function public.send_feedback(
  p_kind text, p_body text, p_page text default null, p_road text default null, p_device text default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select id from public.profiles where id = auth.uid());
  said text := btrim(coalesce(p_body, ''), E' \t\r\n');
begin
  if p_kind is null or p_kind not in ('bug', 'idea', 'other') then
    raise exception 'Pick what it is first.' using errcode = '22023';
  end if;
  if char_length(said) < 3 or char_length(said) > 2000 then
    raise exception 'Write 3 to 2,000 characters.' using errcode = '22023';
  end if;
  -- One at a time, so the limits hold: 10 a day for a member, 40 a day for
  -- everyone signed out together (nothing is kept that could tell them apart).
  perform pg_advisory_xact_lock(hashtext('send_feedback'));
  if (select count(*) from private.feedback
      where user_id is not distinct from me and created_at > now() - interval '1 day')
     >= (case when me is null then 40 else 10 end) then
    raise exception 'Limit reached for today.' using errcode = '54000';
  end if;
  insert into private.feedback (kind, body, user_id, page, road_id, device) values (
    p_kind, said, me,
    case when p_page ~ '^[a-z]{1,20}$' then p_page end,
    case when p_road ~ '^[a-f0-9]{12}$' then p_road end,
    nullif(btrim(left(p_device, 80)), '')
  );
  -- Trouble telling the admin must never lose what they wrote. The admin hears
  -- about their own too, so they can see it work.
  begin
    insert into public.notifications (user_id, kind, actor_id, title, detail)
    select a.user_id, 'admin_feedback', me, left(regexp_replace(said, '\s+', ' ', 'g'), 200), jsonb_build_object('kind', p_kind)
    from private.site_admins a
    where not private.blocked_between(a.user_id, me);
  exception when others then
    raise warning 'feedback: %', sqlerrm;
  end;
end;
$$;
revoke all on function public.send_feedback(text, text, text, text, text) from public;
grant execute on function public.send_feedback(text, text, text, text, text) to anon, authenticated;

-- ---- Reading it, for the site admin only ----
create or replace function public.admin_feedback(p_open boolean default false, p_limit integer default 20)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_site_admin() then
    raise exception 'only the site admin sees feedback' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'open', (select count(*) from private.feedback where done_at is null),
    'total', (select count(*) from private.feedback),
    'items', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id)
      from (
        select f.id, f.kind, f.body, f.page, f.road_id, f.device, f.created_at, f.done_at, p.username, p.display_name
        from private.feedback f
        left join public.profiles p on p.id = f.user_id
        where f.done_at is null or not coalesce(p_open, false)
        order by f.created_at desc, f.id
        limit greatest(1, least(coalesce(p_limit, 20), 500))
      ) x
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.admin_feedback(boolean, integer) from public;
grant execute on function public.admin_feedback(boolean, integer) to authenticated;

create or replace function public.admin_feedback_done(p_id uuid, p_done boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_site_admin() then
    raise exception 'only the site admin sees feedback' using errcode = '42501';
  end if;
  update private.feedback set done_at = case when p_done then now() end where id = p_id;
end;
$$;
revoke all on function public.admin_feedback_done(uuid, boolean) from public;
grant execute on function public.admin_feedback_done(uuid, boolean) to authenticated;
