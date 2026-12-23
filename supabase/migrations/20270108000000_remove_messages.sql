-- Deleting a message leaves "Message removed" in its place (plan 105).
--
-- The words and photo are wiped from the row; only who sent it and when stay,
-- so the chat keeps its order and everyone sees it change at once. The old way
-- (deleting the row) still works for tabs opened before this.

alter table public.messages add column deleted_at timestamptz;

alter table public.messages drop constraint message_says_something;
alter table public.messages add constraint message_says_something check (
  (deleted_at is null and (nullif(btrim(body), '') is not null or media_path is not null))
  or (deleted_at is not null and body is null and media_path is null)
);

create or replace function private.message_before_update()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  -- A removed message isn't an edited one, and it stays removed.
  new.edited_at := case when new.deleted_at is null then now() end;
  return new;
end;
$$;

create or replace function public.remove_message(p_message uuid)
returns public.messages
language plpgsql security definer set search_path = ''
as $$
declare
  m public.messages;
begin
  update public.messages set body = null, media_path = null, media_kind = null, deleted_at = coalesce(deleted_at, now())
  where id = p_message and sender_id = auth.uid()
  returning * into m;
  if m.id is null then
    raise exception 'Not your message.' using errcode = '42501';
  end if;
  return m;
end;
$$;
revoke all on function public.remove_message(uuid) from public, anon;
grant execute on function public.remove_message(uuid) to authenticated;

-- Removed messages count for nothing, the same as when the row was deleted:
-- not as an answer that opens a chat, not as unread, not in a request's count.
create or replace function private.can_send(c uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.in_conversation(c) and (
    select case
      when v.kind = 'group' then true
      else (
        select private.accepts_messages_from(o.user_id, auth.uid())
           or (not private.blocked_between(o.user_id, auth.uid())
               and exists (select 1 from public.messages m where m.conversation_id = c and m.sender_id = o.user_id and m.deleted_at is null))
        from public.conversation_members o
        where o.conversation_id = c and o.user_id <> auth.uid()
      )
    end
    from public.conversations v where v.id = c
  );
$$;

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
  select count(*) into n from public.messages where conversation_id = conv and sender_id = sender and deleted_at is null;
  if n = 0 then return; end if;
  insert into public.notifications (user_id, kind, actor_id, conversation_id, detail)
  values (recipient, 'message', sender, conv, jsonb_build_object('count', n))
  on conflict (user_id, conversation_id) where kind = 'message' and read_at is null
  do update set actor_id = excluded.actor_id, created_at = now(), detail = excluded.detail;
end;
$$;

create or replace function public.my_conversations()
returns table (
  id uuid, kind public.conversation_kind, group_name text, group_short_id text,
  other_id uuid, other_username text, other_display_name text, other_avatar_path text, other_avatar_preset text,
  last_message_at timestamptz, last_body text, last_has_media boolean, last_sender_id uuid,
  unread bigint, can_send boolean, waiting boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select v.* from public.conversations v
    where (v.kind = 'direct' and exists (
            select 1 from public.conversation_members m
            where m.conversation_id = v.id and m.user_id = auth.uid() and not m.pending))
       or (v.kind = 'group' and exists (
            select 1 from public.group_members gm where gm.group_id = v.group_id and gm.user_id = auth.uid()))
  )
  select
    v.id, v.kind, g.name, g.short_id,
    o.id, o.username, o.display_name, o.avatar_path, o.avatar_preset,
    v.last_message_at, lm.body, lm.media_path is not null, lm.sender_id,
    (select count(*) from public.messages x
      where x.conversation_id = v.id and x.sender_id is distinct from auth.uid() and x.deleted_at is null
        and private.message_visible(v.id, x.created_at)
        and x.created_at > coalesce(
          (select r.last_read_at from public.conversation_members r where r.conversation_id = v.id and r.user_id = auth.uid()),
          '-infinity'::timestamptz)),
    private.can_send(v.id),
    coalesce(o.pending, false)
  from mine v
  left join public.groups g on g.id = v.group_id
  left join lateral (
    select p.*, cm.pending from public.conversation_members cm join public.profiles p on p.id = cm.user_id
    where v.kind = 'direct' and cm.conversation_id = v.id and cm.user_id <> auth.uid() limit 1
  ) o on true
  left join lateral (
    select m.body, m.media_path, m.sender_id from public.messages m
    where m.conversation_id = v.id and private.message_visible(v.id, m.created_at)
    order by m.created_at desc limit 1
  ) lm on true
  order by v.last_message_at desc nulls last, v.created_at desc;
$$;
