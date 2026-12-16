-- Follow-ups to the December 15 security review (plan 19.8), from a second,
-- independent read of that change.
--
-- 1. Chat photos follow the same rule as chat messages: someone who joined a
--    group after it went public doesn't get photos sent before.
-- 2. The 20-new-chats-a-day cap counts only chats you started. It counted chats
--    others started with you too, so 20 people messaging someone in a day could
--    stop them starting any.

-- ---- 1. Chat photos ----

create or replace function private.message_media_visible(path text, at timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c uuid;
begin
  begin
    c := split_part(path, '/', 1)::uuid;
  exception when others then
    return false;
  end;
  return private.in_conversation(c) and private.message_visible(c, at);
end;
$$;
revoke all on function private.message_media_visible(text, timestamptz) from public;
grant execute on function private.message_media_visible(text, timestamptz) to authenticated;

drop policy if exists "Read chat photos in your conversations" on storage.objects;
create policy "Read chat photos in your conversations" on storage.objects
  for select to authenticated
  using (bucket_id = 'message-media' and private.message_media_visible(name, created_at));

-- ---- 2. Who started a chat ----

alter table public.conversations add column if not exists started_by uuid
  references public.profiles (id) on delete set null;
create index if not exists conversations_started_by on public.conversations (started_by, created_at)
  where started_by is not null;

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
  -- New chats you started today (an existing chat above doesn't count).
  if (select count(*) from public.conversations
      where started_by = me and kind = 'direct' and created_at > now() - interval '1 day') >= 20 then
    raise exception 'That''s 20 new chats today. Try again tomorrow.' using errcode = '54000';
  end if;
  insert into public.conversations (kind, direct_key, started_by) values ('direct', k, me) returning id into c;
  insert into public.conversation_members (conversation_id, user_id, pending)
  values (c, me, false), (c, p_user, private.dm_held(p_user, me));
  return c;
end;
$$;
