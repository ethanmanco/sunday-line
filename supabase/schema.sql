


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "private";


ALTER SCHEMA "private" OWNER TO "postgres";


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE TYPE "public"."conversation_kind" AS ENUM (
    'direct',
    'group'
);


ALTER TYPE "public"."conversation_kind" OWNER TO "postgres";


CREATE TYPE "public"."dm_policy" AS ENUM (
    'everyone',
    'following',
    'nobody'
);


ALTER TYPE "public"."dm_policy" OWNER TO "postgres";


CREATE TYPE "public"."event_status" AS ENUM (
    'scheduled',
    'cancelled'
);


ALTER TYPE "public"."event_status" OWNER TO "postgres";


CREATE TYPE "public"."follow_status" AS ENUM (
    'pending',
    'accepted'
);


ALTER TYPE "public"."follow_status" OWNER TO "postgres";


CREATE TYPE "public"."group_join_policy" AS ENUM (
    'open',
    'request'
);


ALTER TYPE "public"."group_join_policy" OWNER TO "postgres";


CREATE TYPE "public"."group_role" AS ENUM (
    'organizer',
    'moderator',
    'member'
);


ALTER TYPE "public"."group_role" OWNER TO "postgres";


CREATE TYPE "public"."group_visibility" AS ENUM (
    'public',
    'private'
);


ALTER TYPE "public"."group_visibility" OWNER TO "postgres";


CREATE TYPE "public"."media_kind" AS ENUM (
    'image',
    'gif'
);


ALTER TYPE "public"."media_kind" OWNER TO "postgres";


CREATE TYPE "public"."pavement_condition" AS ENUM (
    'smooth',
    'patchy',
    'rough',
    'loose_gravel'
);


ALTER TYPE "public"."pavement_condition" OWNER TO "postgres";


CREATE TYPE "public"."score_status" AS ENUM (
    'queued',
    'scoring',
    'done',
    'failed'
);


ALTER TYPE "public"."score_status" OWNER TO "postgres";


CREATE TYPE "public"."spot_category" AS ENUM (
    'meetup',
    'scenic',
    'food',
    'gas',
    'parking',
    'track',
    'other'
);


ALTER TYPE "public"."spot_category" OWNER TO "postgres";


CREATE TYPE "public"."spot_group_status" AS ENUM (
    'proposed',
    'accepted'
);


ALTER TYPE "public"."spot_group_status" OWNER TO "postgres";


CREATE TYPE "public"."spot_kind" AS ENUM (
    'point',
    'road'
);


ALTER TYPE "public"."spot_kind" OWNER TO "postgres";


CREATE TYPE "public"."spot_public_status" AS ENUM (
    'none',
    'pending',
    'approved',
    'rejected'
);


ALTER TYPE "public"."spot_public_status" OWNER TO "postgres";


CREATE TYPE "public"."spots_display" AS ENUM (
    'all',
    'selected',
    'groups',
    'none'
);


ALTER TYPE "public"."spots_display" OWNER TO "postgres";


CREATE TYPE "public"."traffic_level" AS ENUM (
    'empty',
    'light',
    'busy'
);


ALTER TYPE "public"."traffic_level" OWNER TO "postgres";


CREATE TYPE "public"."vehicle_kind" AS ENUM (
    'car',
    'motorcycle'
);


ALTER TYPE "public"."vehicle_kind" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."accepts_messages_from"("recipient" "uuid", "sender" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select not private.blocked_between(recipient, sender) and (
    select case p.dm_policy
      when 'everyone' then true
      when 'following' then exists (
        select 1 from public.follows f
        where f.follower_id = recipient and f.followee_id = sender and f.status = 'accepted')
      else false
    end
    from public.profiles p where p.id = recipient
  );
$$;


ALTER FUNCTION "private"."accepts_messages_from"("recipient" "uuid", "sender" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."added_road_key"("p_spot" "uuid") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$ select left(replace(p_spot::text, '-', ''), 12) $$;


ALTER FUNCTION "private"."added_road_key"("p_spot" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."block_after_insert"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  delete from public.follows
  where (follower_id = new.blocker_id and followee_id = new.blocked_id)
     or (follower_id = new.blocked_id and followee_id = new.blocker_id);
  return null;
end;
$$;


ALTER FUNCTION "private"."block_after_insert"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."blocked_between"("a" "uuid", "b" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select a is not null and b is not null and exists (
    select 1 from public.blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)
  );
$$;


ALTER FUNCTION "private"."blocked_between"("a" "uuid", "b" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."blocked_in"("c" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1 from public.conversations v
    join public.conversation_members m on m.conversation_id = v.id and m.user_id <> auth.uid()
    where v.id = c and v.kind = 'direct' and private.blocked_between(m.user_id, auth.uid())
  );
$$;


ALTER FUNCTION "private"."blocked_in"("c" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."can_see_details"("owner" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select owner is not null and (
    owner = auth.uid()
    or (
      not private.blocked_between(auth.uid(), owner)
      and (
        not coalesce((select p.is_private from public.profiles p where p.id = owner), true)
        or exists (
          select 1 from public.follows f
          where f.follower_id = auth.uid() and f.followee_id = owner and f.status = 'accepted'
        )
      )
    )
  );
$$;


ALTER FUNCTION "private"."can_see_details"("owner" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."can_see_group"("g" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (select 1 from public.groups where id = g and (visibility = 'public' or private.is_member(g)));
$$;


ALTER FUNCTION "private"."can_see_group"("g" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."can_see_path"("path" "text") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  owner uuid;
begin
  begin
    owner := split_part(path, '/', 1)::uuid;
  exception when others then
    return false;
  end;
  return private.can_see_details(owner);
end;
$$;


ALTER FUNCTION "private"."can_see_path"("path" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."can_send"("c" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "private"."can_send"("c" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."can_send_path"("path" "text") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  c uuid;
begin
  begin
    c := split_part(path, '/', 1)::uuid;
  exception when others then
    return false;
  end;
  return private.can_send(c);
end;
$$;


ALTER FUNCTION "private"."can_send_path"("path" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."chat_photo_room"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select count(*) < 500 and count(*) filter (where created_at > now() - interval '1 day') < 50
  from storage.objects where bucket_id = 'message-media' and owner_id = auth.uid()::text;
$$;


ALTER FUNCTION "private"."chat_photo_room"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."chat_read_clears"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  update public.notifications set read_at = now()
  where user_id = new.user_id and conversation_id = new.conversation_id and kind in ('message', 'mention') and read_at is null
    and created_at <= new.last_read_at;
  return null;
end;
$$;


ALTER FUNCTION "private"."chat_read_clears"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."check_flaggers"("p_road" "text", "p_kind" "text") RETURNS TABLE("user_id" "uuid", "flagged_at" timestamp with time zone)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select r.user_id, (r.flag_times ->> p_kind)::timestamptz from public.road_ratings r
  where r.road_id = p_road and r.flag_times ? p_kind
    and not exists (select 1 from private.site_admins a where a.user_id = r.user_id);
$$;


ALTER FUNCTION "private"."check_flaggers"("p_road" "text", "p_kind" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."check_road_flags"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  k text;
  kinds text[] := array(select unnest(new.flags) except select 'police');
  existing public.road_checks;
  is_admin boolean := exists (select 1 from private.site_admins where user_id = new.user_id);
begin
  if new.pavement = 'rough' then kinds := kinds || 'rough'::text; end if;
  foreach k in array kinds loop
    select * into existing from public.road_checks where road_id = new.road_id and kind = k;
    if is_admin then
      insert into public.road_checks (road_id, kind, status, flagged_at, decided_at)
      values (new.road_id, k, 'accepted', now(), now())
      on conflict (road_id, kind) do update set status = 'accepted', decided_at = now();
    elsif existing is null then
      if private.flag_count(new.road_id, k, null) >= 3 then
        insert into public.road_checks (road_id, kind) values (new.road_id, k);
      end if;
    elsif existing.status = 'dismissed' and private.flag_count(new.road_id, k, existing.decided_at) >= 3 then
      update public.road_checks set status = 'pending', flagged_at = now(), decided_at = null
      where road_id = new.road_id and kind = k;
    end if;
  end loop;
  return new;
end;
$$;


ALTER FUNCTION "private"."check_road_flags"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."credit_added_road"("p_spot" "uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "private"."credit_added_road"("p_spot" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."decode_line"("p_line" "text") RETURNS TABLE("i" integer, "lng" double precision, "lat" double precision)
    LANGUAGE "plpgsql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
declare
  pos integer := 1;
  n integer := length(p_line);
  la bigint := 0;
  lo bigint := 0;
  k integer;
  b integer;
  shift integer;
  result bigint;
  d bigint;
  idx integer := 0;
begin
  while pos <= n loop
    for k in 0..1 loop
      shift := 0;
      result := 0;
      loop
        b := ascii(substr(p_line, pos, 1)) - 63;
        pos := pos + 1;
        result := result | ((b & 31)::bigint << shift);
        shift := shift + 5;
        exit when b < 32 or pos > n;
      end loop;
      d := case when (result & 1) = 1 then ~(result >> 1) else result >> 1 end;
      if k = 0 then la := la + d; else lo := lo + d; end if;
    end loop;
    i := idx;
    lng := lo / 1e5;
    lat := la / 1e5;
    idx := idx + 1;
    return next;
  end loop;
end;
$$;


ALTER FUNCTION "private"."decode_line"("p_line" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."direct_key"("a" "uuid", "b" "uuid") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$ select least(a::text, b::text) || ':' || greatest(a::text, b::text); $$;


ALTER FUNCTION "private"."direct_key"("a" "uuid", "b" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."dm_held"("recipient" "uuid", "sender" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce((select p.is_private from public.profiles p where p.id = recipient), false)
    and not exists (select 1 from public.follows f
                    where f.follower_id = sender and f.followee_id = recipient and f.status = 'accepted')
    -- They follow you, or asked to: they know who you are.
    and not exists (select 1 from public.follows f
                    where f.follower_id = recipient and f.followee_id = sender);
$$;


ALTER FUNCTION "private"."dm_held"("recipient" "uuid", "sender" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."enforce_row_limit"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  n int;
  cap int := tg_argv[0]::int;
begin
  execute format('select count(*) from public.%I where user_id = $1', tg_table_name) into n using new.user_id;
  if n >= cap then
    raise exception 'Limit of % reached.', cap using errcode = '23514';
  end if;
  return new;
end;
$_$;


ALTER FUNCTION "private"."enforce_row_limit"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."event_after_write"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not new.announce_on_create then return null; end if;
  if tg_op = 'INSERT' then
    perform private.post_event_message(new, format('New event: %s, %s. Open the group''s Events tab to RSVP.', new.title, private.event_when(new)));
  elsif new.status = 'cancelled' and old.status <> 'cancelled' then
    perform private.post_event_message(new, format('Canceled: %s (%s).', new.title, private.event_when(new)));
  elsif new.status = 'scheduled' and old.status = 'cancelled' then
    perform private.post_event_message(new, format('Back on: %s, %s.', new.title, private.event_when(new)));
  elsif new.status = 'scheduled' and new.starts_at is distinct from old.starts_at then
    perform private.post_event_message(new, format('Time change: %s is now %s.', new.title, private.event_when(new)));
  end if;
  return null;
end;
$$;


ALTER FUNCTION "private"."event_after_write"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."event_before_write"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if tg_op = 'INSERT' or new.timezone is distinct from old.timezone then
    begin
      perform now() at time zone new.timezone;
    exception when others then
      raise exception 'Unknown time zone.' using errcode = '22023';
    end;
  end if;
  if tg_op = 'INSERT' then
    new.sent_reminder_at := null;
    new.sent_day_of_at := null;
    new.sent_location_at := null;
    new.status := 'scheduled';
    new := private.event_mark_passed(new);
    new.sent_route_at := new.sent_location_at;
  elsif new.starts_at is distinct from old.starts_at
     or new.remind_before_minutes is distinct from old.remind_before_minutes
     or new.remind_day_of is distinct from old.remind_day_of
     or new.location_release_minutes is distinct from old.location_release_minutes then
    -- New timing: schedule again, skipping moments already past.
    new.sent_reminder_at := null;
    new.sent_day_of_at := null;
    new.sent_location_at := null;
    new := private.event_mark_passed(new);
    new.sent_route_at := new.sent_location_at;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."event_before_write"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "group_id" "uuid" NOT NULL,
    "created_by" "uuid" DEFAULT "auth"."uid"(),
    "title" "text" NOT NULL,
    "description" "text",
    "starts_at" timestamp with time zone NOT NULL,
    "ends_at" timestamp with time zone,
    "timezone" "text" DEFAULT 'America/Chicago'::"text" NOT NULL,
    "status" "public"."event_status" DEFAULT 'scheduled'::"public"."event_status" NOT NULL,
    "location_release_minutes" integer,
    "announce_on_create" boolean DEFAULT true NOT NULL,
    "remind_before_minutes" integer,
    "remind_day_of" boolean DEFAULT true NOT NULL,
    "sent_reminder_at" timestamp with time zone,
    "sent_day_of_at" timestamp with time zone,
    "sent_location_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "sent_route_at" timestamp with time zone,
    CONSTRAINT "events_check" CHECK ((("ends_at" IS NULL) OR ("ends_at" > "starts_at"))),
    CONSTRAINT "events_description_check" CHECK (("char_length"("description") <= 2000)),
    CONSTRAINT "events_location_release_minutes_check" CHECK ((("location_release_minutes" >= 0) AND ("location_release_minutes" <= 20160))),
    CONSTRAINT "events_remind_before_minutes_check" CHECK ((("remind_before_minutes" >= 60) AND ("remind_before_minutes" <= 20160))),
    CONSTRAINT "events_timezone_check" CHECK ((("char_length"("timezone") >= 3) AND ("char_length"("timezone") <= 64))),
    CONSTRAINT "events_title_check" CHECK ((("char_length"("btrim"("title")) >= 3) AND ("char_length"("btrim"("title")) <= 80)))
);


ALTER TABLE "public"."events" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."event_day_of_at"("ev" "public"."events") RETURNS timestamp with time zone
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  select case
    when extract(hour from ev.starts_at at time zone ev.timezone) < 9 then ev.starts_at - interval '1 hour'
    else (date_trunc('day', ev.starts_at at time zone ev.timezone) + interval '8 hours') at time zone ev.timezone
  end;
$$;


ALTER FUNCTION "private"."event_day_of_at"("ev" "public"."events") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."event_group"("e" "uuid") RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$ select group_id from public.events where id = e; $$;


ALTER FUNCTION "private"."event_group"("e" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."event_location_visible"("e" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1 from public.events ev
    where ev.id = e and private.is_member(ev.group_id)
      and private.sees_group_past(ev.group_id, ev.starts_at)
      and (
        private.has_perm(ev.group_id, 'events')
        or ev.location_release_minutes is null
        or now() >= ev.starts_at - make_interval(mins => ev.location_release_minutes)
      )
  );
$$;


ALTER FUNCTION "private"."event_location_visible"("e" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."event_mark_passed"("ev" "public"."events") RETURNS "public"."events"
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO ''
    AS $$
begin
  if ev.remind_before_minutes is not null and now() >= ev.starts_at - make_interval(mins => ev.remind_before_minutes) then
    ev.sent_reminder_at := now();
  end if;
  if ev.remind_day_of and now() >= private.event_day_of_at(ev) then
    ev.sent_day_of_at := now();
  end if;
  if ev.location_release_minutes is not null and now() >= ev.starts_at - make_interval(mins => ev.location_release_minutes) then
    ev.sent_location_at := now();
  end if;
  return ev;
end;
$$;


ALTER FUNCTION "private"."event_mark_passed"("ev" "public"."events") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."event_when"("ev" "public"."events") RETURNS "text"
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  select trim(to_char(ev.starts_at at time zone ev.timezone, 'Dy, Mon FMDD "at" FMHH12:MI AM'));
$$;


ALTER FUNCTION "private"."event_when"("ev" "public"."events") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."events_notify"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  u uuid;
  kind text;
begin
  if tg_op = 'INSERT' then
    if new.status = 'scheduled' then
      for u in select user_id from public.group_members where group_id = new.group_id loop
        perform private.notify(u, 'event_new', new.created_by, new.group_id, new.id, p_title => new.title,
          p_detail => jsonb_build_object('starts_at', new.starts_at));
      end loop;
    end if;
    return null;
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    for u in select user_id from public.group_members where group_id = new.group_id loop
      perform private.notify(u, 'event_cancelled', null, new.group_id, new.id, p_title => new.title);
    end loop;
    return null;
  end if;
  kind := case
    when new.starts_at <> old.starts_at then 'event_changed'
    when new.sent_location_at is not null and old.sent_location_at is null then 'event_location'
    when new.sent_reminder_at is not null and old.sent_reminder_at is null and new.starts_at > now() then 'event_soon'
  end;
  if kind is not null and new.status = 'scheduled' then
    for u in
      select r.user_id from public.event_rsvps r
      join public.group_members m on m.group_id = new.group_id and m.user_id = r.user_id
      where r.event_id = new.id and r.status in ('going', 'maybe')
    loop
      perform private.notify(u, kind, null, new.group_id, new.id, p_title => new.title,
        p_detail => jsonb_build_object('starts_at', new.starts_at));
    end loop;
  end if;
  return null;
end;
$$;


ALTER FUNCTION "private"."events_notify"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."flag_count"("p_road" "text", "p_kind" "text", "p_since" timestamp with time zone) RETURNS integer
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select count(*)::int from public.road_ratings r
  where r.road_id = p_road and r.flag_times ? p_kind
    and (r.flag_times ->> p_kind)::timestamptz > coalesce(p_since, '-infinity'::timestamptz);
$$;


ALTER FUNCTION "private"."flag_count"("p_road" "text", "p_kind" "text", "p_since" timestamp with time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."follow_before_insert"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if private.blocked_between(new.follower_id, new.followee_id) then
    raise exception 'You can''t follow this person.' using errcode = '42501';
  end if;
  new.status := case
    when (select p.is_private from public.profiles p where p.id = new.followee_id) then 'pending'::public.follow_status
    else 'accepted'::public.follow_status
  end;
  new.created_at := now();
  return new;
end;
$$;


ALTER FUNCTION "private"."follow_before_insert"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."follows_notify"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if tg_op = 'INSERT' then
    perform private.notify(new.followee_id,
      case when new.status = 'pending' then 'follow_request' else 'new_follower' end, new.follower_id);
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'accepted' then
    perform private.notify(new.follower_id, 'follow_accepted', new.followee_id);
    update public.notifications set read_at = now()
    where user_id = new.followee_id and kind = 'follow_request' and actor_id = new.follower_id and read_at is null;
  elsif tg_op = 'DELETE' and old.status = 'pending' then
    -- Declined or withdrawn: the request disappears from the list.
    delete from public.notifications
    where user_id = old.followee_id and kind = 'follow_request' and actor_id = old.follower_id and read_at is null;
  end if;
  return null;
end;
$$;


ALTER FUNCTION "private"."follows_notify"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."follows_release_held"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if new.status = 'accepted' and (tg_op = 'INSERT' or old.status = 'pending') then
    perform private.release_held(new.followee_id, new.follower_id);
  end if;
  if tg_op = 'INSERT' then
    perform private.release_held(new.follower_id, new.followee_id);
  end if;
  return null;
end;
$$;


ALTER FUNCTION "private"."follows_release_held"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."group_after_insert"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  insert into public.conversations (kind, group_id) values ('group', new.id);
  return null;
end;
$$;


ALTER FUNCTION "private"."group_after_insert"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."group_color_pick"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if new.color is null then
    select c into new.color
    from generate_series(0, 6) as c
    order by (
      select count(*) from public.groups g
      join public.group_members m on m.group_id = g.id
      where m.user_id = auth.uid() and g.color = c
    ), random()
    limit 1;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."group_color_pick"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."group_file_count"("path" "text") RETURNS integer
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select count(*)::int from storage.objects
  where bucket_id = 'group-images' and split_part(name, '/', 1) = split_part(path, '/', 1);
$$;


ALTER FUNCTION "private"."group_file_count"("path" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."group_mark_public"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if tg_op = 'INSERT' then
    new.went_public_at := null;
  elsif old.visibility = 'private' and new.visibility = 'public' then
    new.went_public_at := now();
  else
    new.went_public_at := old.went_public_at;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."group_mark_public"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."group_role"("g" "uuid") RETURNS "public"."group_role"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select role from public.group_members where group_id = g and user_id = auth.uid();
$$;


ALTER FUNCTION "private"."group_role"("g" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."group_went_public"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  delete from public.spot_groups sg using public.spots s
  where s.id = sg.spot_id and sg.group_id = new.id and s.public_status <> 'approved'
    and (s.owner_id is distinct from auth.uid() or private.spot_in_private_group(s.id));
  -- Coming meets: copies of other members' private spots go too.
  delete from public.event_locations l using public.events ev, public.spots s
  where ev.id = l.event_id and ev.group_id = new.id and ev.starts_at > now()
    and s.id = l.spot_id and s.public_status <> 'approved'
    and (s.owner_id is distinct from auth.uid() or private.spot_in_private_group(s.id));
  delete from public.event_stops t using public.events ev, public.spots s
  where ev.id = t.event_id and ev.group_id = new.id and ev.starts_at > now()
    and s.id = t.spot_id and s.public_status <> 'approved'
    and (s.owner_id is distinct from auth.uid() or private.spot_in_private_group(s.id));
  return null;
end;
$$;


ALTER FUNCTION "private"."group_went_public"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."hand_on_group"("p_group" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  heir uuid;
begin
  loop
    if exists (select 1 from public.group_members where group_id = p_group and role = 'organizer') then return; end if;
    select user_id into heir from public.group_members
    where group_id = p_group
    order by (role = 'moderator') desc, joined_at, user_id limit 1;
    if not found then
      delete from public.groups where id = p_group;
      return;
    end if;
    -- Nobody updated: they left at the same moment, so pick again.
    update public.group_members set role = 'organizer', permissions = '{}'
    where group_id = p_group and user_id = heir;
  end loop;
end;
$$;


ALTER FUNCTION "private"."hand_on_group"("p_group" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."has_perm"("g" "uuid", "perm" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1 from public.group_members
    where group_id = g and user_id = auth.uid()
      and (role = 'organizer' or (role = 'moderator' and perm = any (permissions)))
  );
$$;


ALTER FUNCTION "private"."has_perm"("g" "uuid", "perm" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."heads_up_alerts"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  s record;
begin
  for s in
    select distinct on (sp.owner_id) sp.owner_id, sp.id, sp.name
    from public.spots sp
    where sp.kind = 'road' and sp.line is not null
      and sp.owner_id is distinct from new.created_by
      -- Roads that could be near (spot points sit on their road): within about 60 miles.
      and abs(sp.lat - new.lat) < 1 and abs(sp.lng - new.lng) < 1.2
      and private.near_line(sp.line, new.lng, new.lat, 250)
    order by sp.owner_id, sp.created_at
  loop
    perform private.notify(s.owner_id, 'heads_up_on_road', null, p_spot => s.id, p_title => s.name,
      p_detail => jsonb_build_object('kind', new.kind));
  end loop;
  return null;
end;
$$;


ALTER FUNCTION "private"."heads_up_alerts"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."heads_up_life"("p_kind" "text") RETURNS interval
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  select case p_kind
    when 'police' then interval '1 hour'
    when 'animal' then interval '1 hour'
    when 'crash' then interval '2 hours'
    when 'stalled' then interval '2 hours'
    when 'debris' then interval '3 hours'
    when 'spill' then interval '4 hours'
    when 'flooding' then interval '12 hours'
    when 'work' then interval '12 hours'
  end;
$$;


ALTER FUNCTION "private"."heads_up_life"("p_kind" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."in_conversation"("c" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1 from public.conversations v
    where v.id = c and (
      (v.kind = 'direct' and exists (
        select 1 from public.conversation_members m
        where m.conversation_id = c and m.user_id = auth.uid() and not m.pending))
      or (v.kind = 'group' and private.is_member(v.group_id))
    )
  );
$$;


ALTER FUNCTION "private"."in_conversation"("c" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."in_conversation_path"("path" "text") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  c uuid;
begin
  begin
    c := split_part(path, '/', 1)::uuid;
  exception when others then
    return false;
  end;
  return private.in_conversation(c);
end;
$$;


ALTER FUNCTION "private"."in_conversation_path"("path" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."in_us"("lat" double precision, "lng" double precision) RETURNS boolean
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  select (lat between 24 and 50 and lng between -125 and -66)      -- lower 48
      or (lat between 51 and 72 and lng between -180 and -129)     -- Alaska
      or (lat between 18 and 23 and lng between -161 and -154);    -- Hawaii
$$;


ALTER FUNCTION "private"."in_us"("lat" double precision, "lng" double precision) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."is_added_drivers_road"("p_spot" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select private.is_added_road(p_spot) and exists (
    select 1 from public.road_scores r
    where r.spot_id = p_spot and r.status = 'done' and r.details -> 'not_drivers' = '[]'::jsonb
  );
$$;


ALTER FUNCTION "private"."is_added_drivers_road"("p_spot" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."is_added_road"("p_spot" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1 from public.spots s
    where s.id = p_spot and s.kind = 'road' and s.road_id is null
      and s.public_status = 'approved' and s.reviewed_at is not null
  );
$$;


ALTER FUNCTION "private"."is_added_road"("p_spot" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."is_member"("g" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (select 1 from public.group_members where group_id = g and user_id = auth.uid());
$$;


ALTER FUNCTION "private"."is_member"("g" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."is_site_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (select 1 from private.site_admins where user_id = auth.uid());
$$;


ALTER FUNCTION "private"."is_site_admin"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."join_request_gone"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  delete from public.notifications
  where kind = 'join_request' and group_id = old.group_id and actor_id = old.user_id and read_at is null;
  return null;
end;
$$;


ALTER FUNCTION "private"."join_request_gone"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."join_request_notify"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  gname text;
  u uuid;
begin
  select name into gname from public.groups where id = new.group_id;
  for u in select private.members_with(new.group_id, 'approve') loop
    perform private.notify(u, 'join_request', new.user_id, new.group_id, p_title => gname);
  end loop;
  return null;
end;
$$;


ALTER FUNCTION "private"."join_request_notify"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."line_ok"("p_line" "text") RETURNS boolean
    LANGUAGE "plpgsql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
declare
  ok boolean;
begin
  select count(*) between 2 and 5000
         and bool_and(d.lat between -90 and 90 and d.lng between -180 and 180)
  into ok from private.decode_line(p_line) d;
  return coalesce(ok, false);
exception when others then
  return false;
end;
$$;


ALTER FUNCTION "private"."line_ok"("p_line" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."manages_spot"("sid" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1 from public.spot_groups sg
    where sg.spot_id = sid and sg.status = 'accepted' and private.has_perm(sg.group_id, 'spots')
  );
$$;


ALTER FUNCTION "private"."manages_spot"("sid" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."member_clears_invite"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  delete from public.group_member_invites where group_id = new.group_id and user_id = new.user_id;
  update public.notifications set read_at = now()
  where user_id = new.user_id and kind = 'group_invite' and group_id = new.group_id and read_at is null;
  return null;
end;
$$;


ALTER FUNCTION "private"."member_clears_invite"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."member_joined"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  delete from private.group_removals where group_id = new.group_id and user_id = new.user_id;
  return null;
end;
$$;


ALTER FUNCTION "private"."member_joined"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."member_left"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  vis public.group_visibility;
begin
  select visibility into vis from public.groups where id = old.group_id;
  -- The whole group is being deleted: nothing to tidy.
  if not found then return null; end if;
  delete from public.event_rsvps r using public.events e
  where e.id = r.event_id and e.group_id = old.group_id and r.user_id = old.user_id and e.starts_at > now();
  if vis = 'private' then
    delete from public.spot_groups sg using public.spots s
    where s.id = sg.spot_id and sg.group_id = old.group_id and s.owner_id = old.user_id
      and s.public_status <> 'approved';
  end if;
  perform private.hand_on_group(old.group_id);
  return null;
end;
$$;


ALTER FUNCTION "private"."member_left"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."member_sees_from"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if tg_op = 'INSERT' then
    new.sees_from := (select g.went_public_at from public.groups g where g.id = new.group_id and g.visibility = 'public');
  else
    new.sees_from := old.sees_from;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."member_sees_from"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."members_with"("g" "uuid", "perm" "text") RETURNS SETOF "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select user_id from public.group_members
  where group_id = g and (role = 'organizer' or (role = 'moderator' and perm = any (permissions)));
$$;


ALTER FUNCTION "private"."members_with"("g" "uuid", "perm" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."mentioned_usernames"("body" "text") RETURNS SETOF "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  select distinct lower(m[1])
  from regexp_matches(coalesce(body, ''), '(?:^|[^A-Za-z0-9_@.])@([A-Za-z0-9_]{3,20})(?![A-Za-z0-9_])', 'g') as m
  limit 20;
$$;


ALTER FUNCTION "private"."mentioned_usernames"("body" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."message_after_insert"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  update public.conversations set last_message_at = new.created_at where id = new.conversation_id;
  if new.sender_id is not null then
    insert into public.conversation_members (conversation_id, user_id, last_read_at)
    values (new.conversation_id, new.sender_id, new.created_at)
    on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
  end if;
  return null;
end;
$$;


ALTER FUNCTION "private"."message_after_insert"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."message_before_update"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  -- A removed message isn't an edited one, and it stays removed.
  new.edited_at := case when new.deleted_at is null then now() end;
  return new;
end;
$$;


ALTER FUNCTION "private"."message_before_update"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."message_limits"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if new.sender_id is null then
    return new;
  end if;
  if (select count(*) from public.messages
      where sender_id = new.sender_id and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Slow down: that''s 20 messages in a minute.' using errcode = '54000';
  end if;
  if (select count(*) from public.messages
      where sender_id = new.sender_id and created_at > now() - interval '1 day') >= 500 then
    raise exception 'That''s 500 messages today. Try again tomorrow.' using errcode = '54000';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."message_limits"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."message_media_visible"("path" "text", "at" timestamp with time zone) RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "private"."message_media_visible"("path" "text", "at" timestamp with time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."message_request_follow"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  peer uuid;
begin
  if new.sender_id is null then return null; end if;
  select m.user_id into peer from public.conversation_members m
  where m.conversation_id = new.conversation_id and m.user_id <> new.sender_id and m.pending;
  if peer is not null and not exists (
    select 1 from public.follows where follower_id = new.sender_id and followee_id = peer
  ) then
    insert into public.follows (follower_id, followee_id) values (new.sender_id, peer) on conflict do nothing;
  end if;
  return null;
end;
$$;


ALTER FUNCTION "private"."message_request_follow"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."message_visible"("p_conversation" "uuid", "p_at" timestamp with time zone) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce((
    select v.kind <> 'group' or private.sees_group_past(v.group_id, p_at)
    from public.conversations v where v.id = p_conversation
  ), false);
$$;


ALTER FUNCTION "private"."message_visible"("p_conversation" "uuid", "p_at" timestamp with time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."messages_notify"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  c public.conversations;
  gname text;
  rcpt uuid[];
  mentioned uuid[];
begin
  if new.sender_id is null then return null; end if; -- event posts have their own notifications
  select * into c from public.conversations where id = new.conversation_id;
  select name into gname from public.groups where id = c.group_id;

  select coalesce(array_agg(r.uid), '{}') into rcpt from (
    select user_id as uid from public.conversation_members
    where conversation_id = c.id and c.kind = 'direct' and not pending
    union
    select user_id from public.group_members where group_id = c.group_id and c.kind = 'group'
  ) r
  where r.uid <> new.sender_id and not private.blocked_between(r.uid, new.sender_id);

  select coalesce(array_agg(p.id), '{}') into mentioned
  from public.profiles p
  where p.id = any (rcpt) and p.username in (select private.mentioned_usernames(new.body));

  insert into public.notifications (user_id, kind, actor_id, group_id, conversation_id, title)
  select uid, 'mention', new.sender_id, c.group_id, c.id, gname
  from unnest(mentioned) as uid;

  insert into public.notifications (user_id, kind, actor_id, group_id, conversation_id, title, detail)
  select uid, 'message', new.sender_id, c.group_id, c.id, gname, jsonb_build_object('count', 1)
  from unnest(rcpt) as uid where not (uid = any (mentioned))
  on conflict (user_id, conversation_id) where kind = 'message' and read_at is null
  do update set actor_id = excluded.actor_id, created_at = now(),
    detail = jsonb_build_object('count', coalesce((public.notifications.detail ->> 'count')::int, 1) + 1);
  return null;
end;
$$;


ALTER FUNCTION "private"."messages_notify"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."meters_to_line"("p_line" "text", "p_lng" double precision, "p_lat" double precision) RETURNS double precision
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  with pts as (
    select i, (lng - p_lng) * 111320 * cos(radians(p_lat)) as x, (lat - p_lat) * 110540 as y
    from private.decode_line(p_line)
  ), seg as (
    select a.x as ax, a.y as ay, b.x as bx, b.y as by
    from pts a join pts b on b.i = a.i + 1
  )
  select min(
    case
      when (bx - ax) * (bx - ax) + (by - ay) * (by - ay) = 0 then sqrt(ax * ax + ay * ay)
      else (
        with t as (select greatest(0, least(1, -(ax * (bx - ax) + ay * (by - ay)) / ((bx - ax) * (bx - ax) + (by - ay) * (by - ay)))) as t)
        select sqrt(power(ax + t * (bx - ax), 2) + power(ay + t * (by - ay), 2)) from t
      )
    end
  )
  from seg;
$$;


ALTER FUNCTION "private"."meters_to_line"("p_line" "text", "p_lng" double precision, "p_lat" double precision) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."my_file_count"("bucket" "text") RETURNS integer
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select count(*)::int from storage.objects
  where bucket_id = bucket and split_part(name, '/', 1) = auth.uid()::text;
$$;


ALTER FUNCTION "private"."my_file_count"("bucket" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."my_road_photo_files"() RETURNS integer
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select count(*)::int from storage.objects where bucket_id = 'road-photos' and owner_id = auth.uid()::text;
$$;


ALTER FUNCTION "private"."my_road_photo_files"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."near_line"("p_line" "text", "p_lng" double precision, "p_lat" double precision, "p_meters" double precision) RETURNS boolean
    LANGUAGE "plpgsql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
begin
  return coalesce(private.meters_to_line(p_line, p_lng, p_lat) <= p_meters, false);
exception when others then
  return false;
end;
$$;


ALTER FUNCTION "private"."near_line"("p_line" "text", "p_lng" double precision, "p_lat" double precision, "p_meters" double precision) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."no_password"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  new.encrypted_password := '';
  return new;
end;
$$;


ALTER FUNCTION "private"."no_password"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."notify"("p_user" "uuid", "p_kind" "text", "p_actor" "uuid" DEFAULT NULL::"uuid", "p_group" "uuid" DEFAULT NULL::"uuid", "p_event" "uuid" DEFAULT NULL::"uuid", "p_spot" "uuid" DEFAULT NULL::"uuid", "p_road" "text" DEFAULT NULL::"text", "p_title" "text" DEFAULT NULL::"text", "p_detail" "jsonb" DEFAULT '{}'::"jsonb") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  times int;
begin
  if p_user is null or p_user = p_actor then return; end if;
  if private.blocked_between(p_user, p_actor) then return; end if;
  if p_actor is not null and p_kind in ('follow_request', 'new_follower', 'join_request', 'group_invite') then
    insert into private.notify_log as l (user_id, actor_id, kind, about)
    values (p_user, p_actor, p_kind, coalesce(p_group, '00000000-0000-0000-0000-000000000000'))
    on conflict (user_id, actor_id, kind, about) do update set
      n = case when l.since < now() - interval '1 day' then 1 else l.n + 1 end,
      since = case when l.since < now() - interval '1 day' then now() else l.since end
    returning l.n into times;
    if times > 3 then return; end if;
  end if;
  insert into public.notifications (user_id, kind, actor_id, group_id, event_id, spot_id, road_id, title, detail)
  values (p_user, p_kind, p_actor, p_group, p_event, p_spot, p_road, p_title, coalesce(p_detail, '{}'));
end;
$$;


ALTER FUNCTION "private"."notify"("p_user" "uuid", "p_kind" "text", "p_actor" "uuid", "p_group" "uuid", "p_event" "uuid", "p_spot" "uuid", "p_road" "text", "p_title" "text", "p_detail" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."path_group"("path" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
begin
  return split_part(path, '/', 1)::uuid;
exception when others then
  return null;
end;
$$;


ALTER FUNCTION "private"."path_group"("path" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."post_event_message"("ev" "public"."events", "body" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  insert into public.messages (conversation_id, sender_id, body, event_id)
  select c.id, null, body, ev.id from public.conversations c where c.group_id = ev.group_id;
end;
$$;


ALTER FUNCTION "private"."post_event_message"("ev" "public"."events", "body" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."profile_after_update"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if old.is_private and not new.is_private then
    update public.follows set status = 'accepted' where followee_id = new.id and status = 'pending';
  end if;
  return null;
end;
$$;


ALTER FUNCTION "private"."profile_after_update"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."profile_release_held"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  other uuid;
begin
  if old.is_private and not new.is_private then
    for other in
      select o.user_id from public.conversation_members m
      join public.conversation_members o on o.conversation_id = m.conversation_id and o.user_id <> m.user_id
      where m.user_id = new.id and m.pending
    loop
      perform private.release_held(new.id, other);
    end loop;
  end if;
  return null;
end;
$$;


ALTER FUNCTION "private"."profile_release_held"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."profile_shows_spot"("owner" "uuid", "sid" "uuid", "picked" boolean) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select not private.spot_in_private_group(sid) and coalesce((
    select case p.spots_display
      when 'all' then true
      when 'selected' then picked
      when 'groups' then exists (
        select 1 from public.spot_groups sg join public.profile_spot_groups x on x.group_id = sg.group_id
        where sg.spot_id = sid and sg.status = 'accepted' and x.user_id = owner)
      else false
    end
    from public.profiles p where p.id = owner
  ), false);
$$;


ALTER FUNCTION "private"."profile_shows_spot"("owner" "uuid", "sid" "uuid", "picked" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."push_notification"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  url text := (select value from private.app_settings where key = 'push_function_url');
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_function_secret' limit 1);
begin
  if url is not null and secret is not null and secret <> ''
     and exists (select 1 from public.push_subscriptions where user_id = new.user_id) then
    perform net.http_post(
      url := url,
      body := jsonb_build_object('id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret)
    );
  end if;
  return null;
end;
$$;


ALTER FUNCTION "private"."push_notification"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."random_token"("nbytes" integer) RETURNS "text"
    LANGUAGE "sql"
    SET "search_path" TO ''
    AS $$
  select rtrim(translate(encode(extensions.gen_random_bytes(nbytes), 'base64'), '+/', '-_'), '=');
$$;


ALTER FUNCTION "private"."random_token"("nbytes" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."refuse_removed"("p_group" "uuid", "p_user" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if exists (select 1 from private.group_removals where group_id = p_group and user_id = p_user) then
    raise exception 'You were removed from this group. Ask one of its managers to invite you.' using errcode = '42501';
  end if;
end;
$$;


ALTER FUNCTION "private"."refuse_removed"("p_group" "uuid", "p_user" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."release_held"("recipient" "uuid", "sender" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "private"."release_held"("recipient" "uuid", "sender" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."rep_today"("p_user" "uuid") RETURNS integer
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce(sum(points), 0)::int from public.rep_events
  where user_id = p_user and points > 0 and kind not in ('added', 'added_drivers')
    and decided_at >= (date_trunc('day', now() at time zone 'America/Chicago') at time zone 'America/Chicago');
$$;


ALTER FUNCTION "private"."rep_today"("p_user" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."road_checks_notify"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  f record;
  pts int;
  u uuid;
begin
  if new.status = 'accepted' and (tg_op = 'INSERT' or old.status <> 'accepted') then
    -- Paid: everyone flagging it now, if their account was a week old when they flagged it.
    for f in select * from private.check_flaggers(new.road_id, new.kind) loop
      pts := case
        when (select p.created_at from public.profiles p where p.id = f.user_id) > f.flagged_at - interval '7 days' then 0
        else least(coalesce(new.points, 5), greatest(0, 50 - private.rep_today(f.user_id)))
      end;
      insert into public.rep_events (user_id, road_id, kind, outcome, points)
      values (f.user_id, new.road_id, new.kind, 'confirmed', pts)
      on conflict (user_id, road_id, kind) do update
        set outcome = 'confirmed', points = excluded.points, decided_at = now();
      perform private.notify(f.user_id, 'road_check_helped', null, p_road => new.road_id,
        p_detail => jsonb_build_object('kind', new.kind, 'points', pts));
    end loop;
    delete from private.road_check_flaggers where road_id = new.road_id and kind = new.kind;
  elsif new.status = 'dismissed' and tg_op = 'UPDATE' and old.status <> 'dismissed' then
    for u in
      -- Undoing an accepted check: everyone it paid.
      select e.user_id from public.rep_events e
      where old.status = 'accepted' and e.road_id = new.road_id and e.kind = new.kind and e.outcome = 'confirmed'
      union
      -- Dismissing a waiting one: everyone flagging it when it reached the queue, or now.
      select c.user_id from private.road_check_flaggers c
      where old.status <> 'accepted' and c.road_id = new.road_id and c.kind = new.kind
      union
      select c.user_id from private.check_flaggers(new.road_id, new.kind) c
      where old.status <> 'accepted'
    loop
      insert into public.rep_events (user_id, road_id, kind, outcome, points)
      values (u, new.road_id, new.kind, 'dismissed', case when new.kind = 'rough' then 0 else -3 end)
      on conflict (user_id, road_id, kind) do update
        set outcome = 'dismissed', points = excluded.points, decided_at = now();
    end loop;
    delete from private.road_check_flaggers where road_id = new.road_id and kind = new.kind;
  elsif new.status = 'pending' and (tg_op = 'INSERT' or old.status <> 'pending') then
    insert into private.road_check_flaggers (road_id, kind, user_id)
    select new.road_id, new.kind, c.user_id from private.check_flaggers(new.road_id, new.kind) c
    on conflict do nothing;
    for u in select user_id from private.site_admins loop
      perform private.notify(u, 'admin_road_check', null, p_road => new.road_id, p_detail => jsonb_build_object('kind', new.kind));
    end loop;
  end if;
  return null;
end;
$$;


ALTER FUNCTION "private"."road_checks_notify"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."road_photo_limits"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "private"."road_photo_limits"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."road_scores_notify"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "private"."road_scores_notify"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."run_event_jobs"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  ev public.events%rowtype;
  n int := 0;
begin
  for ev in
    select * from public.events
    where status = 'scheduled' and starts_at > now() - interval '1 hour' and starts_at < now() + interval '15 days'
    for update skip locked
  loop
    begin
      if ev.remind_before_minutes is not null and ev.sent_reminder_at is null
         and now() >= ev.starts_at - make_interval(mins => ev.remind_before_minutes) and now() < ev.starts_at then
        perform private.post_event_message(ev, format('Coming up: %s, %s.', ev.title, private.event_when(ev)));
        update public.events set sent_reminder_at = now() where id = ev.id;
        n := n + 1;
      end if;
      if ev.remind_day_of and ev.sent_day_of_at is null
         and now() >= private.event_day_of_at(ev) and now() < ev.starts_at then
        perform private.post_event_message(ev, format('Today: %s, %s.', ev.title, private.event_when(ev)));
        update public.events set sent_day_of_at = now() where id = ev.id;
        n := n + 1;
      end if;
      -- Only once there's something to see: a spot picked after the release time
      -- is announced on the next run, not before it exists. A route with no spot
      -- yet is posted as the route; the spot still gets its own post (and the
      -- notice to everyone going, events_notify) when it's picked.
      if ev.location_release_minutes is not null and ev.sent_location_at is null
         and now() >= ev.starts_at - make_interval(mins => ev.location_release_minutes) then
        if exists (select 1 from public.event_locations l where l.event_id = ev.id) then
          perform private.post_event_message(ev, format('The location for %s is out. Open the event to see it.', ev.title));
          update public.events set sent_location_at = now(), sent_route_at = now() where id = ev.id;
          n := n + 1;
        elsif ev.sent_route_at is null
          and (exists (select 1 from public.event_roads r where r.event_id = ev.id)
            or exists (select 1 from public.event_stops s where s.event_id = ev.id)) then
          perform private.post_event_message(ev, format('The route for %s is out. Open the event to see it.', ev.title));
          update public.events set sent_route_at = now() where id = ev.id;
          n := n + 1;
        end if;
      end if;
    exception when others then
      raise warning 'Event % skipped: %', ev.id, sqlerrm;
    end;
  end loop;
  return n;
end;
$$;


ALTER FUNCTION "private"."run_event_jobs"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."sees_group_past"("p_group" "uuid", "p_at" timestamp with time zone) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce((
    select not (m.sees_from is not null and p_at < m.sees_from)
    from public.group_members m
    where m.group_id = p_group and m.user_id = auth.uid()
  ), true);
$$;


ALTER FUNCTION "private"."sees_group_past"("p_group" "uuid", "p_at" timestamp with time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."send_sunday_line_reminders"("p_now" timestamp with time zone DEFAULT "now"()) RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  local_now timestamp := p_now at time zone 'America/Chicago';
  sun date := local_now::date + 1;
  u uuid;
  n integer := 0;
begin
  if extract(dow from local_now) <> 6 or extract(hour from local_now) <> 11 then return 0; end if;
  for u in
    update public.sunday_line_reminders set last_sunday = sun
    where last_sunday is distinct from sun
    returning user_id
  loop
    perform private.notify(u, 'sunday_line');
    n := n + 1;
  end loop;
  return n;
end;
$$;


ALTER FUNCTION "private"."send_sunday_line_reminders"("p_now" timestamp with time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."shared_publicly"("sid" "uuid", "gid" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (select 1 from public.spots where id = sid and public_status = 'approved')
     and exists (select 1 from public.groups where id = gid and visibility = 'public');
$$;


ALTER FUNCTION "private"."shared_publicly"("sid" "uuid", "gid" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."spot_before_insert"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if (select count(*) from public.spots where owner_id = new.owner_id) >= 500 then
    raise exception 'Limit of 500 spots reached.' using errcode = '23514';
  end if;
  new.public_status := 'none';
  new.public_note := null;
  new.submitted_at := null;
  new.reviewed_at := null;
  return new;
end;
$$;


ALTER FUNCTION "private"."spot_before_insert"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."spot_before_update"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  reasons text[];
begin
  if old.public_status in ('approved', 'pending')
     and (new.name, new.description, new.category, new.lat, new.lng, new.line,
          new.kind, new.road_id, new.road_region, new.start_frac, new.end_frac)
         is distinct from (old.name, old.description, old.category, old.lat, old.lng, old.line,
          old.kind, old.road_id, old.road_region, old.start_frac, old.end_frac) then
    reasons := private.spot_checks(new);
    new.public_status := case when cardinality(reasons) = 0 then 'approved'::public.spot_public_status else 'pending'::public.spot_public_status end;
    new.public_note := nullif(array_to_string(reasons, '; '), '');
    new.submitted_at := now();
    new.reviewed_at := null;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."spot_before_update"() OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."spots" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "owner_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "kind" "public"."spot_kind" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "category" "public"."spot_category",
    "lat" double precision NOT NULL,
    "lng" double precision NOT NULL,
    "road_id" "text",
    "road_region" "text",
    "start_frac" real,
    "end_frac" real,
    "line" "text",
    "show_on_profile" boolean DEFAULT false NOT NULL,
    "public_status" "public"."spot_public_status" DEFAULT 'none'::"public"."spot_public_status" NOT NULL,
    "public_note" "text",
    "submitted_at" timestamp with time zone,
    "reviewed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "spot_shape" CHECK (((("kind" = 'point'::"public"."spot_kind") AND ("category" IS NOT NULL) AND ("line" IS NULL) AND ("road_id" IS NULL)) OR (("kind" = 'road'::"public"."spot_kind") AND ("line" IS NOT NULL) AND ("category" IS NULL)))),
    CONSTRAINT "spot_stretch" CHECK ((("start_frac" IS NULL) OR ("end_frac" IS NULL) OR ("start_frac" < "end_frac"))),
    CONSTRAINT "spots_description_check" CHECK (("char_length"("description") <= 500)),
    CONSTRAINT "spots_end_frac_check" CHECK ((("end_frac" >= (0)::double precision) AND ("end_frac" <= (1)::double precision))),
    CONSTRAINT "spots_lat_check" CHECK ((("lat" >= ('-90'::integer)::double precision) AND ("lat" <= (90)::double precision))),
    CONSTRAINT "spots_line_check" CHECK (("char_length"("line") <= 20000)),
    CONSTRAINT "spots_lng_check" CHECK ((("lng" >= ('-180'::integer)::double precision) AND ("lng" <= (180)::double precision))),
    CONSTRAINT "spots_name_check" CHECK ((("char_length"("btrim"("name")) >= 2) AND ("char_length"("btrim"("name")) <= 60))),
    CONSTRAINT "spots_road_id_check" CHECK (("road_id" ~ '^[a-f0-9]{12}$'::"text")),
    CONSTRAINT "spots_road_region_check" CHECK (("road_region" ~ '^[a-z0-9-]{2,40}$'::"text")),
    CONSTRAINT "spots_start_frac_check" CHECK ((("start_frac" >= (0)::double precision) AND ("start_frac" <= (1)::double precision)))
);


ALTER TABLE "public"."spots" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."spot_checks"("s" "public"."spots") RETURNS "text"[]
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  reasons text[] := '{}';
  txt text := lower(coalesce(s.name, '') || ' ' || coalesce(s.description, ''));
begin
  if (select created_at from public.profiles where id = s.owner_id) > now() - interval '7 days' then
    reasons := array_append(reasons, 'Account is less than a week old');
  end if;
  if txt ~ '(https?://|www\.|\m[a-z0-9-]{2,}\.(com|net|org|io|co|us|app|gg|ly|me|info|biz|xyz|tv|link|site|online|shop)\M|\m[a-z0-9-]+\.[a-z]{2,}/|\mdot com\M|@[a-z0-9-]+\.|\d{3}[-. )]*\d{3}[-. ]*\d{4})' then
    reasons := array_append(reasons, 'Has a link, email address, or phone number');
  end if;
  if exists (select 1 from private.blocked_words w where txt ~ ('\m' || w.word)) then
    reasons := array_append(reasons, 'Has a word on the review list');
  end if;
  if not private.in_us(s.lat, s.lng) then
    reasons := array_append(reasons, 'Outside the United States');
  end if;
  if s.kind = 'point' and s.category = 'other' then
    reasons := array_append(reasons, 'Category is "other"');
  end if;
  if s.kind = 'point' and exists (
    select 1 from public.spots o
    where o.id <> s.id and o.public_status = 'approved' and o.kind = 'point'
      and abs(o.lat - s.lat) < 0.001 and abs(o.lng - s.lng) < 0.0012
  ) then
    reasons := array_append(reasons, 'Very close to a spot already on the map');
  end if;
  if s.kind = 'road' and s.road_id is not null and exists (
    select 1 from public.spots o
    where o.id <> s.id and o.public_status = 'approved' and o.kind = 'road' and o.road_id = s.road_id
      and coalesce(o.start_frac, 0) < coalesce(s.end_frac, 1) and coalesce(s.start_frac, 0) < coalesce(o.end_frac, 1)
  ) then
    reasons := array_append(reasons, 'Overlaps a road already on the map');
  end if;
  if (select count(*) from public.spots o
      where o.owner_id = s.owner_id and o.id <> s.id and o.submitted_at > now() - interval '1 day') >= 5 then
    reasons := array_append(reasons, 'More than 5 submissions today');
  end if;
  return reasons;
end;
$$;


ALTER FUNCTION "private"."spot_checks"("s" "public"."spots") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."spot_deleted"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  delete from public.rep_events
  where road_id = private.added_road_key(old.id) and kind in ('added', 'added_drivers');
  return null;
end;
$$;


ALTER FUNCTION "private"."spot_deleted"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."spot_groups_notify"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  u uuid;
  gname text;
  sname text;
begin
  select name into gname from public.groups where id = new.group_id;
  select name into sname from public.spots where id = new.spot_id;
  if tg_op = 'INSERT' and new.status = 'proposed' then
    for u in select private.members_with(new.group_id, 'spots') loop
      perform private.notify(u, 'group_spot_proposed', new.added_by, new.group_id, null, new.spot_id, p_title => gname,
        p_detail => jsonb_build_object('spot', sname));
    end loop;
  elsif tg_op = 'UPDATE' and old.status = 'proposed' and new.status = 'accepted' then
    perform private.notify(new.added_by, 'group_spot_accepted', null, new.group_id, null, new.spot_id, p_title => gname,
      p_detail => jsonb_build_object('spot', sname));
  end if;
  return null;
end;
$$;


ALTER FUNCTION "private"."spot_groups_notify"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."spot_in_member_group"("sid" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1 from public.spot_groups sg
    where sg.spot_id = sid and private.is_member(sg.group_id)
      and (sg.status = 'accepted' or sg.added_by = auth.uid() or private.has_perm(sg.group_id, 'spots'))
  );
$$;


ALTER FUNCTION "private"."spot_in_member_group"("sid" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."spot_in_private_group"("sid" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1 from public.spot_groups sg join public.groups g on g.id = sg.group_id
    where sg.spot_id = sid and g.visibility = 'private'
  );
$$;


ALTER FUNCTION "private"."spot_in_private_group"("sid" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."spot_line_changed"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if new.line is distinct from old.line then
    delete from public.road_scores where spot_id = new.id;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."spot_line_changed"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."spot_line_check"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if new.line is not null and (tg_op = 'INSERT' or new.line is distinct from old.line) and not private.line_ok(new.line) then
    raise exception 'That road''s line can''t be read.' using errcode = '23514';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."spot_line_check"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."spot_place_off_public"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if new.kind = 'point' and new.public_status <> 'none' then
    new.public_status := 'none';
    new.public_note := null;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."spot_place_off_public"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."spot_profile_pick"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if new.show_on_profile and private.spot_in_private_group(new.id) then
    new.show_on_profile := false;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."spot_profile_pick"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."spots_notify"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "private"."spots_notify"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."start_scoring"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  url text := (select value from private.app_settings where key = 'score_dispatch_url');
  token text;
begin
  -- A new ask, not the job putting a request back after a failed try (the schedule retries those).
  if tg_op = 'UPDATE' and old.status = 'scoring' then
    return null;
  end if;
  select decrypted_secret into token from vault.decrypted_secrets where name = 'github_dispatch_token' limit 1;
  if url is null or token is null or token = '' then
    return null;
  end if;
  perform net.http_post(
    url := url,
    body := '{"ref": "main"}'::jsonb,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || token,
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'sunday-line-score-now',
      'Content-Type', 'application/json'
    )
  );
  return null;
end;
$$;


ALTER FUNCTION "private"."start_scoring"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."sunday_area_limit"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  -- In for this one already (another tab or device): the table's own rule answers, and the app treats it as done.
  if exists (select 1 from public.sunday_line_going where user_id = new.user_id and sunday = new.sunday and area = new.area) then
    return new;
  end if;
  if (select count(*) from public.sunday_line_going where user_id = new.user_id and sunday = new.sunday) >= 3 then
    raise exception 'Limit: 3 areas a Sunday.' using errcode = '54000';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."sunday_area_limit"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."sweep_heads_ups"() RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$ delete from public.heads_ups where expires_at < now() - interval '1 day'; $$;


ALTER FUNCTION "private"."sweep_heads_ups"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."sweep_notifications"() RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  delete from public.notifications
  where (read_at is not null and read_at < now() - interval '60 days') or created_at < now() - interval '120 days';
$$;


ALTER FUNCTION "private"."sweep_notifications"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."sweep_view_counts"() RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  delete from private.road_views where day < (now() at time zone 'America/Chicago')::date - 120;
  delete from private.page_views where day < (now() at time zone 'America/Chicago')::date - 400;
  delete from private.page_views_hourly where hour < (now() at time zone 'America/Chicago') - interval '90 days';
$$;


ALTER FUNCTION "private"."sweep_view_counts"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."tell_admin_activity"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  total bigint;
begin
  -- Telling the admin must never stop someone from joining or saving.
  begin
    execute format('select count(*) from %I.%I', tg_table_schema, tg_table_name) into total;
    insert into public.notifications as n (user_id, kind, detail)
    select a.user_id, 'admin_activity', jsonb_build_object('what', tg_argv[0], 'count', 1, 'total', total)
    from private.site_admins a
    where a.user_id is distinct from auth.uid()
    on conflict (user_id, (detail ->> 'what')) where kind = 'admin_activity' and read_at is null
    do update set
      detail = excluded.detail || jsonb_build_object('count', (n.detail ->> 'count')::int + 1),
      created_at = now();
  exception when others then
    raise warning 'admin activity: %', sqlerrm;
  end;
  return null;
end;
$$;


ALTER FUNCTION "private"."tell_admin_activity"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."tell_admin_traffic"("p_now" timestamp with time zone DEFAULT "now"()) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_hour timestamp := date_trunc('hour', p_now at time zone 'America/Chicago');
  v_visits integer;
  v_usual numeric;
  v_from text;
  v_from_visits integer;
begin
  select coalesce(sum(views), 0) into v_visits from private.page_views_hourly
  where hour = v_hour and page in ('visit_guest', 'visit_member');
  if v_visits < 30 then
    return;
  end if;
  select coalesce(sum(views), 0) / 168.0 into v_usual from private.page_views_hourly
  where hour >= v_hour - interval '7 days' and hour < v_hour and page in ('visit_guest', 'visit_member');
  if v_visits < 3 * v_usual then
    return;
  end if;
  if exists (select 1 from private.traffic_alerts
             where told_at > p_now - interval '12 hours' and v_visits < 2 * visits) then
    return;
  end if;
  -- The place that sent the most, if it sent five or more. Many apps hide where
  -- a tap came from, and those count as direct, which says nothing.
  select substr(page, length('visit_from_') + 1), views into v_from, v_from_visits from private.page_views_hourly
  where hour = v_hour and page like 'visit\_from\_%' and page <> 'visit_from_direct' and views >= 5
  order by views desc, page limit 1;
  insert into private.traffic_alerts (told_at, visits) values (p_now, v_visits);
  insert into public.notifications (user_id, kind, detail)
  select user_id, 'admin_traffic', jsonb_build_object(
    'count', v_visits, 'usual', round(v_usual), 'since', to_char(v_hour, 'FMHH12 AM'), 'from', v_from, 'from_visits', v_from_visits)
  from private.site_admins;
end;
$$;


ALTER FUNCTION "private"."tell_admin_traffic"("p_now" timestamp with time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."time_flags"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  kinds text[] := array(select unnest(new.flags) except select 'police');
begin
  if new.pavement = 'rough' then kinds := kinds || 'rough'::text; end if;
  new.flag_times := coalesce((
    select jsonb_object_agg(k, case when tg_op = 'UPDATE' and old.flag_times ? k then old.flag_times -> k else to_jsonb(now()) end)
    from unnest(kinds) k
  ), '{}'::jsonb);
  return new;
end;
$$;


ALTER FUNCTION "private"."time_flags"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."username_has_slur"("p_name" "text") RETURNS boolean
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $_$
  with s as (select translate(lower(p_name), '0134578', 'oieastb') as v)
  select
    replace(s.v, '_', '') ~ '(n+i+gg+(e+r+|a+|u+h+)|f+a+g+(o|e|i)+t+|t+r+a+n+n+(y+|i+e+)|w+e+t+b+a+c+k+|b+e+a+n+e+r+|r+a+g+h+e+a+d+|t+o+w+e+l+h+e+a+d+)'
    or exists (
      select 1
      from regexp_split_to_table(s.v, '_') as part
      where regexp_replace(part, '[0-9]', '', 'g')
        ~ '^(f+a+g+s?|n+i+g+s?|s+p+i+c+k?s?|k+i+k+e+s?|c+o+o+n+s?|g+o+o+k+s?|c+h+i+n+k+s?|d+y+k+e+s?|r+e+t+a+r+d+(e+d+|s)?|p+a+k+i+s?|j+a+p+s?|w+o+p+s?|n+e+g+r+o+e?s?)$'
    )
  from s
$_$;


ALTER FUNCTION "private"."username_has_slur"("p_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."vehicle_photo_limit"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if (select count(*) from public.vehicle_photos where vehicle_id = new.vehicle_id) >= 8 then
    raise exception 'Limit of 8 photos per vehicle reached.' using errcode = '23514';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."vehicle_photo_limit"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."accept_group_spot"("p_spot" "uuid", "p_group" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not private.has_perm(p_group, 'spots') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  update public.spot_groups set status = 'accepted' where spot_id = p_spot and group_id = p_group;
  if not found then
    raise exception 'That spot isn''t in this group.' using errcode = 'P0002';
  end if;
end;
$$;


ALTER FUNCTION "public"."accept_group_spot"("p_spot" "uuid", "p_group" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."add_heads_up"("p_kind" "text", "p_lng" double precision, "p_lat" double precision, "p_note" "text" DEFAULT NULL::"text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid uuid := auth.uid();
  new_id uuid;
begin
  if uid is null or not exists (select 1 from public.profiles where id = uid) then
    raise exception 'sign in and set up a profile first' using errcode = '42501';
  end if;
  if private.heads_up_life(p_kind) is null then
    raise exception 'unknown kind of heads-up' using errcode = '23514';
  end if;
  if (select count(*) from public.heads_ups where created_by = uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'that''s the limit for today' using errcode = '54000';
  end if;
  insert into public.heads_ups (kind, lng, lat, note, created_by, expires_at)
  values (p_kind, p_lng, p_lat, nullif(btrim(p_note), ''), uid, now() + private.heads_up_life(p_kind))
  returning id into new_id;
  return new_id;
end;
$$;


ALTER FUNCTION "public"."add_heads_up"("p_kind" "text", "p_lng" double precision, "p_lat" double precision, "p_note" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."add_spot_to_group"("p_spot" "uuid", "p_group" "uuid") RETURNS "public"."spot_group_status"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  st public.spot_group_status;
  vis public.group_visibility;
begin
  if not exists (select 1 from public.spots where id = p_spot and owner_id = auth.uid()) then
    raise exception 'Not your spot.' using errcode = '42501';
  end if;
  if not private.is_member(p_group) then
    raise exception 'Join the group first.' using errcode = '42501';
  end if;
  select visibility into vis from public.groups where id = p_group;
  if vis = 'public' and private.spot_in_private_group(p_spot) then
    raise exception 'A spot in a private group can''t go in a public group.' using errcode = '23514';
  end if;
  st := case when private.has_perm(p_group, 'spots') then 'accepted'::public.spot_group_status else 'proposed'::public.spot_group_status end;
  insert into public.spot_groups (spot_id, group_id, status, added_by)
  values (p_spot, p_group, st, auth.uid())
  on conflict (spot_id, group_id) do nothing;
  if vis = 'private' then
    update public.spots set show_on_profile = false where id = p_spot and show_on_profile;
  end if;
  return (select status from public.spot_groups where spot_id = p_spot and group_id = p_group);
end;
$$;


ALTER FUNCTION "public"."add_spot_to_group"("p_spot" "uuid", "p_group" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_feedback"("p_open" boolean DEFAULT false, "p_limit" integer DEFAULT 20) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."admin_feedback"("p_open" boolean, "p_limit" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_feedback_done"("p_id" "uuid", "p_done" boolean) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not private.is_site_admin() then
    raise exception 'only the site admin sees feedback' using errcode = '42501';
  end if;
  update private.feedback set done_at = case when p_done then now() end where id = p_id;
end;
$$;


ALTER FUNCTION "public"."admin_feedback_done"("p_id" "uuid", "p_done" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_recent_heads_ups"("p_limit" integer DEFAULT 30) RETURNS TABLE("id" "uuid", "kind" "text", "lng" double precision, "lat" double precision, "note" "text", "created_at" timestamp with time zone, "expires_at" timestamp with time zone, "still_count" integer, "gone_count" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not private.is_site_admin() then
    raise exception 'only the site admin sees recent heads-ups' using errcode = '42501';
  end if;
  return query
    select h.id, h.kind, h.lng, h.lat, h.note, h.created_at, h.expires_at,
           (select count(*)::int from public.heads_up_votes v where v.heads_up_id = h.id and v.still_there),
           (select count(*)::int from public.heads_up_votes v where v.heads_up_id = h.id and not v.still_there)
    from public.heads_ups h
    order by h.created_at desc
    limit greatest(1, least(coalesce(p_limit, 30), 100));
end;
$$;


ALTER FUNCTION "public"."admin_recent_heads_ups"("p_limit" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_stats"("p_days" integer DEFAULT 30, "p_from" "date" DEFAULT NULL::"date", "p_to" "date" DEFAULT NULL::"date", "p_group" "text" DEFAULT 'day'::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_today date := (now() at time zone 'America/Chicago')::date;
  v_group text := case when p_group in ('hour', 'day', 'week', 'month') then p_group else 'day' end;
  v_series jsonb;
  v_previous jsonb;
  v_start date;
  v_from date;
  v_to date;
  v_len integer;
  v_prev_from date;
  v_from_ts timestamptz;
  v_end_ts timestamptz;
  v_prev_ts timestamptz;
  v_week_ts timestamptz := ((v_today - 6)::timestamp at time zone 'America/Chicago');
  result jsonb;
begin
  if not private.is_site_admin() then
    raise exception 'only the site admin sees site stats' using errcode = '42501';
  end if;

  -- The first day anything happened on the site.
  v_start := least(
    coalesce((select min(created_at at time zone 'America/Chicago')::date from public.profiles), v_today),
    coalesce((select min(day) from private.page_views), v_today)
  );

  if p_from is not null then
    v_from := p_from;
    v_to := least(coalesce(p_to, v_today), v_today);
  elsif coalesce(p_days, 30) <= 0 then
    v_from := v_start;
    v_to := v_today;
  else
    v_to := v_today;
    v_from := v_today - (least(p_days, 1096) - 1);
  end if;
  if v_from > v_to then
    v_from := v_to;
  end if;
  -- At most three years at a time.
  v_from := greatest(v_from, v_to - 1095);
  -- By the hour: at most 14 days (336 bars).
  if v_group = 'hour' then
    v_from := greatest(v_from, v_to - 13);
  end if;
  v_len := v_to - v_from + 1;
  v_prev_from := v_from - v_len;
  v_from_ts := (v_from::timestamp at time zone 'America/Chicago');
  v_end_ts := ((v_to + 1)::timestamp at time zone 'America/Chicago');
  v_prev_ts := (v_prev_from::timestamp at time zone 'America/Chicago');

  with
  activity as (
    -- Who did something, and when. Only used for counts below.
    select user_id, updated_at as at from public.road_ratings
    union all select user_id, reported_at from public.speed_reports
    union all select sender_id, created_at from public.messages where sender_id is not null
    union all select user_id, last_read_at from public.conversation_members where last_read_at is not null
    union all select created_by, created_at from public.heads_ups where created_by is not null
    union all select user_id, voted_at from public.heads_up_votes
    union all select owner_id, updated_at from public.spots
    union all select user_id, updated_at from public.event_rsvps
    union all select created_by, created_at from public.events where created_by is not null
    union all select follower_id, created_at from public.follows
    union all select user_id, joined_at from public.group_members
    union all select id, updated_at from public.profiles
    union all select id, last_sign_in_at from auth.users where last_sign_in_at is not null
  ),
  -- Every day of this period and the one before, with its bucket (day, week or month).
  days as (
    select d::date as day,
      (d::date >= v_from) as is_current,
      greatest(
        date_trunc(case when v_group = 'hour' then 'day' else v_group end, d::date::timestamp)::date,
        case when d::date >= v_from then v_from else v_prev_from end
      ) as bucket
    from generate_series(v_prev_from, v_to, interval '1 day') d
  ),
  daily as (
    select days.day, days.is_current, days.bucket,
      coalesce(s.n, 0) as signups, coalesce(r.n, 0) as reviews, coalesce(h.n, 0) as heads_ups,
      coalesce(sp.n, 0) as spots, coalesce(m.n, 0) as messages,
      coalesce(v.views, 0) as views, coalesce(v.visits, 0) as visits,
      coalesce(v.new_visitors, 0) as new_visitors, coalesce(v.returning_visitors, 0) as returning_visitors
    from days
    left join (select (created_at at time zone 'America/Chicago')::date as day, count(*) as n from public.profiles
               where created_at >= v_prev_ts group by 1) s on s.day = days.day
    left join (select (created_at at time zone 'America/Chicago')::date as day, count(*) as n from public.road_ratings
               where created_at >= v_prev_ts group by 1) r on r.day = days.day
    left join (select (created_at at time zone 'America/Chicago')::date as day, count(*) as n from public.heads_ups
               where created_at >= v_prev_ts group by 1) h on h.day = days.day
    left join (select (created_at at time zone 'America/Chicago')::date as day, count(*) as n from public.spots
               where created_at >= v_prev_ts group by 1) sp on sp.day = days.day
    left join (select (created_at at time zone 'America/Chicago')::date as day, count(*) as n from public.messages
               where created_at >= v_prev_ts group by 1) m on m.day = days.day
    left join (select day,
                 sum(views) filter (where page not like 'visit%') as views,
                 sum(views) filter (where page in ('visit_guest', 'visit_member')) as visits,
                 sum(views) filter (where page = 'visitor_new') as new_visitors,
                 sum(views) filter (where page = 'visitor_return') as returning_visitors
               from private.page_views where day >= v_prev_from group by day) v on v.day = days.day
  ),
  active as (
    -- Distinct people per bucket, not a sum of days.
    select days.bucket, days.is_current, count(distinct a.user_id) as n
    from activity a
    join days on days.day = (a.at at time zone 'America/Chicago')::date
    where a.at >= v_prev_ts and a.at < v_end_ts
    group by 1, 2
  ),
  buckets as (
    select daily.bucket, daily.is_current,
      sum(signups) as signups, sum(reviews) as reviews, sum(heads_ups) as heads_ups, sum(spots) as spots,
      sum(messages) as messages, sum(views) as views, sum(visits) as visits,
      sum(new_visitors) as new_visitors, sum(returning_visitors) as returning_visitors
    from daily group by 1, 2
  ),
  series as (
    select b.is_current, jsonb_agg(jsonb_build_object(
      'day', b.bucket,
      'signups', b.signups,
      'active', coalesce(a.n, 0),
      'reviews', b.reviews,
      'heads_ups', b.heads_ups,
      'spots', b.spots,
      'messages', b.messages,
      'views', b.views,
      'visits', b.visits,
      'new_visitors', b.new_visitors,
      'returning_visitors', b.returning_visitors
    ) order by b.bucket) as rows
    from buckets b
    left join active a on a.bucket = b.bucket and a.is_current = b.is_current
    group by b.is_current
  ),
  contributors as (
    select p.username, p.display_name,
      (select count(*) from public.road_ratings r where r.user_id = p.id) as reviews,
      (select count(*) from public.heads_ups h where h.created_by = p.id) as heads_ups,
      (select count(*) from public.spots s where s.owner_id = p.id and s.public_status = 'approved') as public_spots
    from public.profiles p
  )
  select jsonb_build_object(
    'days', v_len,
    'since', v_from,
    'until', v_to,
    'today', v_today,
    'first_day', v_start,
    'group', v_group,
    'previous_since', v_prev_from,
    'people', jsonb_build_object(
      'accounts', (select count(*) from auth.users),
      'profiles', (select count(*) from public.profiles),
      'private_profiles', (select count(*) from public.profiles where is_private),
      'new_7d', (select count(*) from public.profiles where created_at >= v_week_ts),
      'new_period', (select count(*) from public.profiles where created_at >= v_from_ts and created_at < v_end_ts),
      'active_today', (select count(distinct user_id) from activity where at >= (v_today::timestamp at time zone 'America/Chicago')),
      'active_7d', (select count(distinct user_id) from activity where at >= v_week_ts),
      'active_period', (select count(distinct user_id) from activity where at >= v_from_ts and at < v_end_ts),
      'follows', (select count(*) from public.follows where status = 'accepted'),
      'vehicles', (select count(*) from public.vehicles),
      'photos', (select count(*) from public.profile_media) + (select count(*) from public.vehicle_photos),
      'push_people', (select count(distinct user_id) from public.push_subscriptions),
      'push_devices', (select count(*) from public.push_subscriptions)
    ),
    'traffic', jsonb_build_object(
      'views_today', (select coalesce(sum(views), 0) from private.page_views
                      where day = v_today and page not like 'visit%'),
      'views_7d', (select coalesce(sum(views), 0) from private.page_views
                   where day >= v_today - 6 and page not like 'visit%'),
      'views_period', (select coalesce(sum(views), 0) from private.page_views
                       where day between v_from and v_to and page not like 'visit%'),
      'visits_today', (select coalesce(sum(views), 0) from private.page_views
                       where day = v_today and page in ('visit_guest', 'visit_member')),
      'visits_7d', (select coalesce(sum(views), 0) from private.page_views
                    where day >= v_today - 6 and page in ('visit_guest', 'visit_member')),
      'visits_period', (select coalesce(sum(views), 0) from private.page_views
                        where day between v_from and v_to and page in ('visit_guest', 'visit_member')),
      'member_visits_7d', (select coalesce(sum(views), 0) from private.page_views
                           where day >= v_today - 6 and page = 'visit_member'),
      'new_visitors_period', (select coalesce(sum(views), 0) from private.page_views
                              where day between v_from and v_to and page = 'visitor_new'),
      'returning_visitors_period', (select coalesce(sum(views), 0) from private.page_views
                                    where day between v_from and v_to and page = 'visitor_return'),
      'visitors_since', (select min(day) from private.page_views where page like 'visitor_%'),
      'counting_since', (select min(day) from private.page_views),
      'pages', coalesce((
        select jsonb_agg(jsonb_build_object('page', page, 'views', views) order by views desc, page)
        from (select page, sum(views) as views from private.page_views
              where day between v_from and v_to and page not like 'visit%' group by page) x
      ), '[]'::jsonb)
    ),
    'roads', jsonb_build_object(
      'reviews', (select count(*) from public.road_ratings),
      'reviews_7d', (select count(*) from public.road_ratings where created_at >= v_week_ts),
      'roads_reviewed', (select count(distinct road_id) from public.road_ratings),
      'speed_reports', (select count(*) from public.speed_reports),
      'checks_waiting', (select count(*) from public.road_checks where status = 'pending'),
      'checks_accepted', (select count(*) from public.road_checks where status = 'accepted'),
      'most_viewed', coalesce((
        select jsonb_agg(jsonb_build_object('road_id', road_id, 'views', views) order by views desc, road_id)
        from (select road_id, sum(views) as views from private.road_views
              where day between v_from and v_to group by road_id order by 2 desc, 1 limit 10) x
      ), '[]'::jsonb),
      'most_reviewed', coalesce((
        select jsonb_agg(jsonb_build_object('road_id', road_id, 'reviews', reviews) order by reviews desc, road_id)
        from (select road_id, count(*) as reviews from public.road_ratings
              group by road_id order by 2 desc, 1 limit 10) x
      ), '[]'::jsonb)
    ),
    'spots', jsonb_build_object(
      'spots', (select count(*) from public.spots),
      'public', (select count(*) from public.spots where public_status = 'approved'),
      'waiting', (select count(*) from public.spots where public_status = 'pending'),
      'scored_roads', (select count(*) from public.road_scores where status = 'done'),
      'heads_ups', (select count(*) from public.heads_ups),
      'heads_ups_live', (select count(*) from public.heads_ups where expires_at > now()),
      'heads_ups_7d', (select count(*) from public.heads_ups where created_at >= v_week_ts)
    ),
    'groups', jsonb_build_object(
      'groups', (select count(*) from public.groups),
      'public_groups', (select count(*) from public.groups where visibility = 'public'),
      'memberships', (select count(*) from public.group_members),
      'events_upcoming', (select count(*) from public.events where status = 'scheduled' and starts_at > now()),
      'events', (select count(*) from public.events),
      'rsvps', (select count(*) from public.event_rsvps),
      'messages_7d', (select count(*) from public.messages where created_at >= v_week_ts),
      'messages_period', (select count(*) from public.messages where created_at >= v_from_ts and created_at < v_end_ts),
      'chats_active_7d', (select count(distinct conversation_id) from public.messages where created_at >= v_week_ts)
    ),
    'notifications', jsonb_build_object(
      'sent_7d', (select count(*) from public.notifications where created_at >= v_week_ts),
      'pushed_7d', (select count(*) from public.notifications where pushed_at >= v_week_ts)
    ),
    'series', coalesce((select rows from series where is_current), '[]'::jsonb),
    'previous', coalesce((select rows from series where not is_current), '[]'::jsonb),
    'contributors', coalesce((
      select jsonb_agg(to_jsonb(c) order by c.reviews + c.heads_ups + c.public_spots desc, c.username)
      from (select * from contributors where reviews + heads_ups + public_spots > 0
            order by reviews + heads_ups + public_spots desc, username limit 10) c
    ), '[]'::jsonb),
    'makes', coalesce((
      select jsonb_agg(jsonb_build_object('make', make, 'count', n) order by n desc, make)
      from (select initcap(lower(trim(make))) as make, count(*) as n from public.vehicles
            where trim(coalesce(make, '')) <> '' group by 1 order by 2 desc, 1 limit 8) x
    ), '[]'::jsonb)
  ) into result;

  -- By the hour (11.74): the same counts per hour. Page views and visits come
  -- from the hourly counter, which starts when this migration ran.
  if v_group = 'hour' then
    with
  activity as (
    -- Who did something, and when. Only used for counts below.
    select user_id, updated_at as at from public.road_ratings
    union all select user_id, reported_at from public.speed_reports
    union all select sender_id, created_at from public.messages where sender_id is not null
    union all select user_id, last_read_at from public.conversation_members where last_read_at is not null
    union all select created_by, created_at from public.heads_ups where created_by is not null
    union all select user_id, voted_at from public.heads_up_votes
    union all select owner_id, updated_at from public.spots
    union all select user_id, updated_at from public.event_rsvps
    union all select created_by, created_at from public.events where created_by is not null
    union all select follower_id, created_at from public.follows
    union all select user_id, joined_at from public.group_members
    union all select id, updated_at from public.profiles
    union all select id, last_sign_in_at from auth.users where last_sign_in_at is not null
  ),
    hours as (
      select h as hour, (h >= v_from::timestamp) as is_current
      from generate_series(v_prev_from::timestamp, (v_to + 1)::timestamp - interval '1 hour', interval '1 hour') h
    ),
    hourly as (
      select hours.hour, hours.is_current,
        coalesce(s.n, 0) as signups, coalesce(r.n, 0) as reviews, coalesce(h.n, 0) as heads_ups,
        coalesce(sp.n, 0) as spots, coalesce(m.n, 0) as messages, coalesce(a.n, 0) as active,
        coalesce(v.views, 0) as views, coalesce(v.visits, 0) as visits,
        coalesce(v.new_visitors, 0) as new_visitors, coalesce(v.returning_visitors, 0) as returning_visitors
      from hours
      left join (select date_trunc('hour', created_at at time zone 'America/Chicago') as hour, count(*) as n from public.profiles
                 where created_at >= v_prev_ts and created_at < v_end_ts group by 1) s on s.hour = hours.hour
      left join (select date_trunc('hour', created_at at time zone 'America/Chicago') as hour, count(*) as n from public.road_ratings
                 where created_at >= v_prev_ts and created_at < v_end_ts group by 1) r on r.hour = hours.hour
      left join (select date_trunc('hour', created_at at time zone 'America/Chicago') as hour, count(*) as n from public.heads_ups
                 where created_at >= v_prev_ts and created_at < v_end_ts group by 1) h on h.hour = hours.hour
      left join (select date_trunc('hour', created_at at time zone 'America/Chicago') as hour, count(*) as n from public.spots
                 where created_at >= v_prev_ts and created_at < v_end_ts group by 1) sp on sp.hour = hours.hour
      left join (select date_trunc('hour', created_at at time zone 'America/Chicago') as hour, count(*) as n from public.messages
                 where created_at >= v_prev_ts and created_at < v_end_ts group by 1) m on m.hour = hours.hour
      left join (select date_trunc('hour', at at time zone 'America/Chicago') as hour, count(distinct user_id) as n from activity
                 where at >= v_prev_ts and at < v_end_ts group by 1) a on a.hour = hours.hour
      left join (select hour,
                   sum(views) filter (where page not like 'visit%') as views,
                   sum(views) filter (where page in ('visit_guest', 'visit_member')) as visits,
                   sum(views) filter (where page = 'visitor_new') as new_visitors,
                   sum(views) filter (where page = 'visitor_return') as returning_visitors
                 from private.page_views_hourly where hour >= v_prev_from::timestamp group by hour) v on v.hour = hours.hour
    )
    select
      coalesce(jsonb_agg(jsonb_build_object('day', to_char(hour, 'YYYY-MM-DD"T"HH24:00'), 'signups', signups, 'active', active, 'reviews', reviews, 'heads_ups', heads_ups,
        'spots', spots, 'messages', messages, 'views', views, 'visits', visits,
        'new_visitors', new_visitors, 'returning_visitors', returning_visitors,
        'future', hour > date_trunc('hour', now() at time zone 'America/Chicago')) order by hour) filter (where is_current), '[]'::jsonb),
      coalesce(jsonb_agg(jsonb_build_object('day', to_char(hour, 'YYYY-MM-DD"T"HH24:00'), 'signups', signups, 'active', active, 'reviews', reviews, 'heads_ups', heads_ups,
        'spots', spots, 'messages', messages, 'views', views, 'visits', visits,
        'new_visitors', new_visitors, 'returning_visitors', returning_visitors) order by hour)
        filter (where not is_current), '[]'::jsonb)
    into v_series, v_previous
    from hourly;
    result := result || jsonb_build_object('series', v_series, 'previous', v_previous);
  end if;
  result := result || jsonb_build_object('hourly_since', (select to_char(min(hour), 'YYYY-MM-DD"T"HH24:00') from private.page_views_hourly));

  return result;
end;
$$;


ALTER FUNCTION "public"."admin_stats"("p_days" integer, "p_from" "date", "p_to" "date", "p_group" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_visit_sources"("p_from" "date", "p_to" "date") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not private.is_site_admin() then
    raise exception 'only the site admin sees site stats' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'since', (select min(day) from private.page_views where page like 'visit\_from\_%'),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'visits', visits) order by visits desc, source)
      from (
        select substr(page, length('visit_from_') + 1) as source, sum(views) as visits
        from private.page_views
        where page like 'visit\_from\_%' and day between p_from and p_to
        group by 1
      ) x
    ), '[]'::jsonb)
  );
end;
$$;


ALTER FUNCTION "public"."admin_visit_sources"("p_from" "date", "p_to" "date") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."am_site_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$ select private.is_site_admin(); $$;


ALTER FUNCTION "public"."am_site_admin"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."answer_group_invite"("p_group" "uuid", "p_accept" boolean) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := auth.uid();
begin
  if not exists (select 1 from public.group_member_invites where group_id = p_group and user_id = me) then
    raise exception 'No such invite.' using errcode = 'P0002';
  end if;
  delete from public.group_member_invites where group_id = p_group and user_id = me;
  if p_accept then
    insert into public.group_members (group_id, user_id) values (p_group, me) on conflict do nothing;
    delete from public.join_requests where group_id = p_group and user_id = me;
  end if;
  update public.notifications set read_at = now()
  where user_id = me and kind = 'group_invite' and group_id = p_group and read_at is null;
end;
$$;


ALTER FUNCTION "public"."answer_group_invite"("p_group" "uuid", "p_accept" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."chat_people"("p_conversation" "uuid") RETURNS TABLE("id" "uuid", "username" "text", "display_name" "text", "avatar_path" "text", "avatar_preset" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select p.id, p.username, p.display_name, p.avatar_path, p.avatar_preset
  from public.conversations c
  join lateral (
    select user_id from public.conversation_members where conversation_id = c.id and c.kind = 'direct'
    union
    select user_id from public.group_members where group_id = c.group_id and c.kind = 'group'
  ) r on true
  join public.profiles p on p.id = r.user_id
  where c.id = p_conversation and private.in_conversation(p_conversation)
    and p.id <> auth.uid() and not private.blocked_between(p.id, auth.uid())
  order by p.display_name
  limit 500;
$$;


ALTER FUNCTION "public"."chat_people"("p_conversation" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."claim_push"("p_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  n public.notifications;
begin
  update public.notifications set pushed_at = now()
  where id = p_id and pushed_at is null and read_at is null and created_at > now() - interval '15 minutes'
  returning * into n;
  if n.id is null then return null; end if;
  return to_jsonb(n) || jsonb_build_object(
    'actor', (select jsonb_build_object('username', username, 'display_name', display_name) from public.profiles where id = n.actor_id),
    'group', (select jsonb_build_object('short_id', short_id) from public.groups where id = n.group_id),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth))
                         from public.push_subscriptions where user_id = n.user_id), '[]'::jsonb),
    -- The start of the latest message by whoever it's from (messages, mentions).
    'said', case when n.kind in ('message', 'mention') and n.conversation_id is not null and n.actor_id is not null then
      (select jsonb_build_object('body', m.body, 'photo', m.media_path is not null) from public.messages m
       where m.conversation_id = n.conversation_id and m.sender_id = n.actor_id
       order by m.created_at desc limit 1) end,
    'timezone', (select e.timezone from public.events e where e.id = n.event_id),
    'unread', (select count(*) from public.notifications x where x.user_id = n.user_id and x.read_at is null)
  );
end;
$$;


ALTER FUNCTION "public"."claim_push"("p_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."claim_score_jobs"("p_limit" integer DEFAULT 10) RETURNS TABLE("spot_id" "uuid", "name" "text", "line" "text", "lat" double precision, "lng" double precision)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  update public.road_scores
  set status = 'failed', note = coalesce(note, 'Scoring stopped partway. Ask again later.')
  where status = 'scoring' and started_at < now() - interval '1 hour' and attempts >= 3;

  return query
  with picked as (
    select r.spot_id from public.road_scores r
    where (r.status = 'queued' or (r.status = 'scoring' and r.started_at < now() - interval '1 hour'))
      and r.attempts < 3
    order by r.requested_at
    limit greatest(1, least(p_limit, 50))
    for update skip locked
  ), upd as (
    update public.road_scores r set status = 'scoring', started_at = now(), attempts = r.attempts + 1
    from picked where r.spot_id = picked.spot_id
    returning r.spot_id
  )
  select s.id, s.name, s.line, s.lat, s.lng from upd join public.spots s on s.id = upd.spot_id;
end;
$$;


ALTER FUNCTION "public"."claim_score_jobs"("p_limit" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."count_view"("p_page" "text", "p_road" "text" DEFAULT NULL::"text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  today date := (now() at time zone 'America/Chicago')::date;
  v_hour timestamp := date_trunc('hour', now() at time zone 'America/Chicago');
begin
  if p_page is null or p_page not in (
    'visit_guest', 'visit_member', 'visitor_new', 'visitor_return',
    'visit_from_google', 'visit_from_bing', 'visit_from_duckduckgo', 'visit_from_other_search',
    'visit_from_ai', 'visit_from_reddit', 'visit_from_facebook', 'visit_from_instagram',
    'visit_from_x', 'visit_from_youtube', 'visit_from_other_site', 'visit_from_direct',
    'map', 'road', 'group', 'groups', 'event', 'profile', 'people', 'messages',
    'notifications', 'spots', 'about', 'me', 'join', 'signin', 'state', 'other', 'sky', 'weekend'
  ) then
    return;
  end if;
  if auth.uid() is not null and private.is_site_admin() then
    return;
  end if;
  insert into private.page_views (day, page, views) values (today, p_page, 1)
  on conflict (day, page) do update set views = private.page_views.views + 1;
  insert into private.page_views_hourly (hour, page, views) values (v_hour, p_page, 1)
  on conflict (hour, page) do update set views = private.page_views_hourly.views + 1;
  if p_page = 'road' and p_road ~ '^[a-f0-9]{12}$' then
    insert into private.road_views (day, road_id, views) values (today, p_road, 1)
    on conflict (day, road_id) do update set views = private.road_views.views + 1;
  end if;
end;
$_$;


ALTER FUNCTION "public"."count_view"("p_page" "text", "p_road" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."count_visit"("p_pages" "text"[], "p_road" "text" DEFAULT NULL::"text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."count_visit"("p_pages" "text"[], "p_road" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_group"("p_name" "text", "p_description" "text", "p_home_area" "text", "p_visibility" "public"."group_visibility", "p_join_policy" "public"."group_join_policy") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := auth.uid();
  g uuid;
  sid text;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then
    raise exception 'Set up your profile first.' using errcode = '42501';
  end if;
  if (select count(*) from public.group_members where user_id = me and role = 'organizer') >= 20 then
    raise exception 'You can organize up to 20 groups.' using errcode = '23514';
  end if;
  sid := private.random_token(9);
  insert into public.groups (short_id, name, description, home_area, visibility, join_policy, created_by)
  values (sid, btrim(p_name), nullif(btrim(p_description), ''), nullif(btrim(p_home_area), ''), p_visibility, p_join_policy, me)
  returning id into g;
  insert into public.group_members (group_id, user_id, role) values (g, me, 'organizer');
  return sid;
end;
$$;


ALTER FUNCTION "public"."create_group"("p_name" "text", "p_description" "text", "p_home_area" "text", "p_visibility" "public"."group_visibility", "p_join_policy" "public"."group_join_policy") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_invite"("p_group" "uuid", "p_label" "text", "p_expires_at" timestamp with time zone, "p_max_uses" integer) RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  tok text;
  inv uuid;
begin
  if not private.has_perm(p_group, 'invites') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if (select count(*) from public.group_invites where group_id = p_group and revoked_at is null) >= 50 then
    raise exception 'Too many open invite links. Revoke some first.' using errcode = '23514';
  end if;
  tok := private.random_token(16);
  insert into public.group_invites (group_id, created_by, label, expires_at, max_uses)
  values (p_group, auth.uid(), nullif(btrim(p_label), ''), p_expires_at, p_max_uses)
  returning id into inv;
  insert into private.invite_tokens (invite_id, token_hash) values (inv, extensions.digest(tok, 'sha256'));
  return tok;
end;
$$;


ALTER FUNCTION "public"."create_invite"("p_group" "uuid", "p_label" "text", "p_expires_at" timestamp with time zone, "p_max_uses" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."decide_join_request"("p_group" "uuid", "p_user" "uuid", "p_approve" boolean) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not private.has_perm(p_group, 'approve') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.join_requests where group_id = p_group and user_id = p_user) then
    raise exception 'No such request.' using errcode = 'P0002';
  end if;
  delete from public.join_requests where group_id = p_group and user_id = p_user;
  if p_approve then
    insert into public.group_members (group_id, user_id) values (p_group, p_user) on conflict do nothing;
    perform private.notify(p_user, 'join_approved', null, p_group,
      p_title => (select name from public.groups where id = p_group));
  end if;
  -- The request is handled for every approver.
  update public.notifications set read_at = now()
  where kind = 'join_request' and group_id = p_group and actor_id = p_user and read_at is null;
end;
$$;


ALTER FUNCTION "public"."decide_join_request"("p_group" "uuid", "p_user" "uuid", "p_approve" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."delete_my_account"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  -- The sign-in record goes, and with it the profile and everything of theirs.
  delete from auth.users where id = me;
end;
$$;


ALTER FUNCTION "public"."delete_my_account"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."drop_push_device"("p_endpoint" "text") RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$ delete from public.push_subscriptions where endpoint = p_endpoint; $$;


ALTER FUNCTION "public"."drop_push_device"("p_endpoint" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."fail_score_job"("p_spot" "uuid", "p_note" "text") RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  update public.road_scores
  set status = case when attempts >= 3 then 'failed'::public.score_status else 'queued'::public.score_status end,
      note = left(p_note, 300)
  where spot_id = p_spot and status = 'scoring';
$$;


ALTER FUNCTION "public"."fail_score_job"("p_spot" "uuid", "p_note" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."finish_score_job"("p_spot" "uuid", "p_scores" "jsonb", "p_details" "jsonb") RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  update public.road_scores
  set status = 'done', scores = p_scores, details = p_details, scored_at = now(), note = null
  where spot_id = p_spot and status = 'scoring';
$$;


ALTER FUNCTION "public"."finish_score_job"("p_spot" "uuid", "p_scores" "jsonb", "p_details" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."follow_counts"("person" "uuid") RETURNS TABLE("followers" bigint, "following" bigint)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select
    (select count(*) from public.follows where followee_id = person and status = 'accepted'),
    (select count(*) from public.follows where follower_id = person and status = 'accepted');
$$;


ALTER FUNCTION "public"."follow_counts"("person" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."group_member_count"("p_group" "uuid") RETURNS bigint
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select count(*) from public.group_members m
  where m.group_id = p_group
    and exists (select 1 from public.groups g where g.id = p_group and (g.visibility = 'public' or private.is_member(p_group)));
$$;


ALTER FUNCTION "public"."group_member_count"("p_group" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."group_visitor_summary"("p_group" "uuid") RETURNS TABLE("organizer_username" "text", "organizer_display_name" "text", "organizer_avatar_path" "text", "organizer_avatar_preset" "text", "upcoming_events" integer)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select
    p.username::text,
    p.display_name::text,
    p.avatar_path,
    p.avatar_preset,
    (
      select count(*)::int from public.events e
      where e.group_id = g.id and e.status = 'scheduled' and coalesce(e.ends_at, e.starts_at) > now()
    )
  from public.groups g
  left join public.group_members m on m.group_id = g.id and m.role = 'organizer'
  left join public.profiles p on p.id = m.user_id
  where g.id = p_group and private.can_see_group(g.id);
$$;


ALTER FUNCTION "public"."group_visitor_summary"("p_group" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."invite_preview"("p_token" "text") RETURNS TABLE("group_name" "text", "short_id" "text", "visibility" "public"."group_visibility", "member_count" bigint, "usable" boolean)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  with found as (
    select g.id, g.name, g.short_id, g.visibility,
           (i.revoked_at is null and (i.expires_at is null or i.expires_at > now())
            and (i.max_uses is null or i.use_count < i.max_uses)) as usable
    from private.invite_tokens t
    join public.group_invites i on i.id = t.invite_id
    join public.groups g on g.id = i.group_id
    where t.token_hash = extensions.digest(p_token, 'sha256')
  )
  select f.name, f.short_id, f.visibility,
         (select count(*) from public.group_members m where m.group_id = f.id), f.usable
  from found f
  where f.usable or f.visibility = 'public' or private.is_member(f.id);
$$;


ALTER FUNCTION "public"."invite_preview"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."invite_to_group"("p_group" "uuid", "p_username" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := auth.uid();
  them uuid;
  gname text;
begin
  if not private.has_perm(p_group, 'invites') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select id into them from public.profiles where username = lower(btrim(p_username));
  -- A block looks the same as "no such member", so it can't be probed.
  if them is null or private.blocked_between(me, them) then
    raise exception 'No member with that username.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.group_members where group_id = p_group and user_id = them) then
    raise exception 'They''re already in the group.' using errcode = '23505';
  end if;
  if exists (select 1 from public.group_member_invites where group_id = p_group and user_id = them) then return; end if;
  if (select count(*) from public.group_member_invites where invited_by = me and created_at > now() - interval '1 day') >= 50
     or (select coalesce(sum(n), 0) from private.notify_log
         where actor_id = me and kind = 'group_invite' and since > now() - interval '1 day') >= 50 then
    raise exception 'That''s the limit for today.' using errcode = '54000';
  end if;
  insert into public.group_member_invites (group_id, user_id, invited_by) values (p_group, them, me);
  select name into gname from public.groups where id = p_group;
  perform private.notify(them, 'group_invite', me, p_group, p_title => gname);
end;
$$;


ALTER FUNCTION "public"."invite_to_group"("p_group" "uuid", "p_username" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."join_group"("p_group" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then
    raise exception 'Set up your profile first.' using errcode = '42501';
  end if;
  if private.is_member(p_group) then return; end if;
  if not exists (select 1 from public.groups where id = p_group and visibility = 'public' and join_policy = 'open') then
    raise exception 'This group needs an invite or approval.' using errcode = '42501';
  end if;
  perform private.refuse_removed(p_group, me);
  insert into public.group_members (group_id, user_id) values (p_group, me);
  delete from public.join_requests where group_id = p_group and user_id = me;
end;
$$;


ALTER FUNCTION "public"."join_group"("p_group" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."live_heads_ups"("w" double precision, "s" double precision, "e" double precision, "n" double precision) RETURNS TABLE("id" "uuid", "kind" "text", "lng" double precision, "lat" double precision, "note" "text", "created_at" timestamp with time zone, "expires_at" timestamp with time zone, "still_count" integer, "mine" boolean)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select h.id, h.kind, h.lng, h.lat, h.note, h.created_at, h.expires_at,
         (select count(*)::int from public.heads_up_votes v where v.heads_up_id = h.id and v.still_there),
         coalesce(h.created_by = auth.uid(), false)
  from public.heads_ups h
  where h.expires_at > now() and h.lng between w and e and h.lat between s and n
  order by h.created_at desc
  limit 300;
$$;


ALTER FUNCTION "public"."live_heads_ups"("w" double precision, "s" double precision, "e" double precision, "n" double precision) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."mark_notifications_read"("p_ids" "uuid"[] DEFAULT NULL::"uuid"[]) RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and (p_ids is null or id = any (p_ids));
$$;


ALTER FUNCTION "public"."mark_notifications_read"("p_ids" "uuid"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."mark_read"("p_conversation" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not private.in_conversation(p_conversation) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  insert into public.conversation_members (conversation_id, user_id, last_read_at)
  values (p_conversation, auth.uid(), now())
  on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
end;
$$;


ALTER FUNCTION "public"."mark_read"("p_conversation" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."message_candidates"("q" "text" DEFAULT NULL::"text") RETURNS TABLE("id" "uuid", "username" "text", "display_name" "text", "avatar_path" "text", "avatar_preset" "text", "reach" "text", "has_chat" boolean)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  with term as (
    select lower(btrim(coalesce(q, ''))) as t,
           replace(replace(replace(lower(btrim(coalesce(q, ''))), '\', '\\'), '%', '\%'), '_', '\_') as e
  ),
  base as (
    select p.* from public.profiles p, term
    where (char_length(term.t) >= 2
           and (p.username like term.e || '%' or lower(p.display_name) like '%' || term.e || '%'))
       or (char_length(term.t) < 2 and p.id in (
             select followee_id from public.follows where follower_id = auth.uid() and status = 'accepted'
             union
             select follower_id from public.follows where followee_id = auth.uid() and status = 'accepted'))
  )
  select b.id, b.username, b.display_name, b.avatar_path, b.avatar_preset,
    case
      when x.conv is not null and exists (
        select 1 from public.conversation_members m where m.conversation_id = x.conv and m.user_id = b.id and not m.pending)
        then case when private.can_send(x.conv) then 'direct' else 'closed' end
      when not private.accepts_messages_from(b.id, auth.uid()) then 'closed'
      when private.dm_held(b.id, auth.uid()) then 'request'
      else 'direct'
    end,
    x.conv is not null
  from base b
  cross join term
  left join lateral (
    select c.id as conv from public.conversations c where c.direct_key = private.direct_key(auth.uid(), b.id)
  ) x on true
  where auth.uid() is not null and b.id <> auth.uid() and not private.blocked_between(auth.uid(), b.id)
  order by (b.username = term.t) desc, (b.username like term.e || '%') desc, b.display_name
  limit 30;
$$;


ALTER FUNCTION "public"."message_candidates"("q" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."my_conversations"() RETURNS TABLE("id" "uuid", "kind" "public"."conversation_kind", "group_name" "text", "group_short_id" "text", "other_id" "uuid", "other_username" "text", "other_display_name" "text", "other_avatar_path" "text", "other_avatar_preset" "text", "last_message_at" timestamp with time zone, "last_body" "text", "last_has_media" boolean, "last_sender_id" "uuid", "unread" bigint, "can_send" boolean, "waiting" boolean)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."my_conversations"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."my_solo_groups"() RETURNS SETOF "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select m.group_id from public.group_members m
  where m.user_id = auth.uid()
    and not exists (select 1 from public.group_members o where o.group_id = m.group_id and o.user_id <> m.user_id);
$$;


ALTER FUNCTION "public"."my_solo_groups"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."profile_spot_public_groups"("p_user" "uuid") RETURNS TABLE("spot_id" "uuid", "group_name" "text", "short_id" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select sg.spot_id, g.name, g.short_id
  from public.profile_spots(p_user) s
  join public.spot_groups sg on sg.spot_id = s.id and sg.status = 'accepted'
  join public.groups g on g.id = sg.group_id and g.visibility = 'public'
  order by g.name;
$$;


ALTER FUNCTION "public"."profile_spot_public_groups"("p_user" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."profile_spots"("p_user" "uuid") RETURNS SETOF "public"."spots"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select s.* from public.spots s
  where s.owner_id = p_user
    and private.can_see_details(p_user)
    and (s.public_status = 'approved' or private.profile_shows_spot(p_user, s.id, s.show_on_profile))
  order by s.created_at desc
  limit 500;
$$;


ALTER FUNCTION "public"."profile_spots"("p_user" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."redeem_invite"("p_token" "text") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := auth.uid();
  inv public.group_invites%rowtype;
  sid text;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then
    raise exception 'Set up your profile first.' using errcode = '42501';
  end if;
  -- Lock the invite so its use limit holds when several people join at once.
  select i.* into inv
  from private.invite_tokens t join public.group_invites i on i.id = t.invite_id
  where t.token_hash = extensions.digest(p_token, 'sha256')
  for update of i;
  if inv.id is null then
    raise exception 'This invite link doesn''t work.' using errcode = 'P0002';
  end if;
  select short_id into sid from public.groups where id = inv.group_id;
  if exists (select 1 from public.group_members where group_id = inv.group_id and user_id = me) then
    return sid;
  end if;
  if inv.revoked_at is not null or (inv.expires_at is not null and inv.expires_at <= now())
     or (inv.max_uses is not null and inv.use_count >= inv.max_uses) then
    raise exception 'This invite link has expired.' using errcode = '42501';
  end if;
  perform private.refuse_removed(inv.group_id, me);
  insert into public.group_members (group_id, user_id) values (inv.group_id, me);
  update public.group_invites set use_count = use_count + 1 where id = inv.id;
  delete from public.join_requests where group_id = inv.group_id and user_id = me;
  return sid;
end;
$$;


ALTER FUNCTION "public"."redeem_invite"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."remove_member"("p_group" "uuid", "p_user" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  mine public.group_role := private.group_role(p_group);
  theirs public.group_role;
begin
  select role into theirs from public.group_members where group_id = p_group and user_id = p_user;
  if theirs is null then
    raise exception 'Not a member.' using errcode = 'P0002';
  end if;
  if mine is null or theirs = 'organizer' or p_user = auth.uid() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if not coalesce(mine = 'organizer' or (theirs = 'member' and private.has_perm(p_group, 'remove')), false) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  delete from public.group_members where group_id = p_group and user_id = p_user;
  insert into private.group_removals (group_id, user_id) values (p_group, p_user)
  on conflict (group_id, user_id) do update set removed_at = now();
end;
$$;


ALTER FUNCTION "public"."remove_member"("p_group" "uuid", "p_user" "uuid") OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."messages" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "conversation_id" "uuid" NOT NULL,
    "sender_id" "uuid" DEFAULT "auth"."uid"(),
    "body" "text",
    "media_path" "text",
    "media_kind" "public"."media_kind",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "edited_at" timestamp with time zone,
    "event_id" "uuid",
    "deleted_at" timestamp with time zone,
    CONSTRAINT "media_in_sender_folder" CHECK ((("media_path" IS NULL) OR ("media_path" ~ (((('^'::"text" || ("conversation_id")::"text") || '/'::"text") || ("sender_id")::"text") || '-[A-Za-z0-9_.-]{1,80}$'::"text")))),
    CONSTRAINT "media_kind_with_path" CHECK ((("media_path" IS NULL) = ("media_kind" IS NULL))),
    CONSTRAINT "message_says_something" CHECK (((("deleted_at" IS NULL) AND ((NULLIF("btrim"("body"), ''::"text") IS NOT NULL) OR ("media_path" IS NOT NULL))) OR (("deleted_at" IS NOT NULL) AND ("body" IS NULL) AND ("media_path" IS NULL)))),
    CONSTRAINT "messages_body_check" CHECK (("char_length"("body") <= 2000)),
    CONSTRAINT "system_messages_have_an_event" CHECK ((("sender_id" IS NOT NULL) OR ("event_id" IS NOT NULL)))
);


ALTER TABLE "public"."messages" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."remove_message"("p_message" "uuid") RETURNS "public"."messages"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."remove_message"("p_message" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."remove_push_subscription"("p_endpoint" "text") RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$ delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid(); $$;


ALTER FUNCTION "public"."remove_push_subscription"("p_endpoint" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."remove_spot_from_group"("p_spot" "uuid", "p_group" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not (
    exists (select 1 from public.spots where id = p_spot and owner_id = auth.uid())
    or private.has_perm(p_group, 'spots')
  ) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  delete from public.spot_groups where spot_id = p_spot and group_id = p_group;
end;
$$;


ALTER FUNCTION "public"."remove_spot_from_group"("p_spot" "uuid", "p_group" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."rep_summary"("p_user" "uuid") RETURNS TABLE("points" integer, "confirmed" integer, "dismissed" integer, "trusted" boolean, "added" integer, "drivers" integer)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."rep_summary"("p_user" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."request_road_score"("p_spot" "uuid") RETURNS "public"."score_status"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  s public.spots%rowtype;
  cur public.road_scores%rowtype;
begin
  select * into s from public.spots where id = p_spot;
  if s.id is null or not (
    s.owner_id = auth.uid()
    or exists (select 1 from public.spot_groups sg
               where sg.spot_id = p_spot and sg.status = 'accepted' and private.is_member(sg.group_id))
  ) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if s.kind <> 'road' or s.line is null then
    raise exception 'Only roads can be scored.' using errcode = '22023';
  end if;
  select * into cur from public.road_scores where spot_id = p_spot;
  if cur.spot_id is not null and cur.status <> 'failed' then
    return cur.status;
  end if;
  if (select count(*) from public.road_scores
      where requested_by = auth.uid() and requested_at > now() - interval '1 day') >= 20 then
    raise exception 'That''s 20 score requests today. Try again tomorrow.' using errcode = '23514';
  end if;
  insert into public.road_scores (spot_id, status, requested_by, requested_at, attempts, note)
  values (p_spot, 'queued', auth.uid(), now(), 0, null)
  on conflict (spot_id) do update
    set status = 'queued', requested_by = auth.uid(), requested_at = now(), attempts = 0, note = null,
        started_at = null;
  return 'queued';
end;
$$;


ALTER FUNCTION "public"."request_road_score"("p_spot" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."review_road_check"("p_road" "text", "p_kind" "text", "p_accept" boolean, "p_points" integer DEFAULT NULL::integer) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  pts smallint := case when p_accept then least(40, greatest(1, coalesce(p_points, 5))) end;
begin
  if not private.is_site_admin() then
    raise exception 'only the site admin reviews road checks' using errcode = '42501';
  end if;
  insert into public.road_checks (road_id, kind, status, decided_at, points)
  values (p_road, p_kind, case when p_accept then 'accepted' else 'dismissed' end, now(), pts)
  on conflict (road_id, kind) do update
    set status = case when p_accept then 'accepted' else 'dismissed' end, decided_at = now(),
        points = coalesce(pts, public.road_checks.points);
end;
$$;


ALTER FUNCTION "public"."review_road_check"("p_road" "text", "p_kind" "text", "p_accept" boolean, "p_points" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."review_spot"("p_spot" "uuid", "p_approve" boolean, "p_note" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not private.is_site_admin() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  update public.spots
  set public_status = case when p_approve then 'approved'::public.spot_public_status else 'rejected'::public.spot_public_status end,
      public_note = nullif(btrim(p_note), ''),
      reviewed_at = now()
  where id = p_spot and public_status in ('pending', 'approved');
  if not found then
    raise exception 'Nothing to review.' using errcode = 'P0002';
  end if;
end;
$$;


ALTER FUNCTION "public"."review_spot"("p_spot" "uuid", "p_approve" boolean, "p_note" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."revoke_invite"("p_invite" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  g uuid;
begin
  select group_id into g from public.group_invites where id = p_invite;
  if g is null or not private.has_perm(g, 'invites') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  update public.group_invites set revoked_at = now() where id = p_invite and revoked_at is null;
end;
$$;


ALTER FUNCTION "public"."revoke_invite"("p_invite" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."road_photos"("p_road" "text", "p_limit" integer DEFAULT 24) RETURNS TABLE("id" "uuid", "path" "text", "caption" "text", "created_at" timestamp with time zone, "mine" boolean, "username" "text", "display_name" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."road_photos"("p_road" "text", "p_limit" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."road_reviews"("p_road" "text", "p_limit" integer DEFAULT 10) RETURNS TABLE("user_id" "uuid", "display_name" "text", "username" "text", "worth" smallint, "local_best" boolean, "flags" "text"[], "pavement" "public"."pavement_condition", "vehicle" "public"."vehicle_kind", "note" "text", "updated_at" timestamp with time zone)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select
    case when s.shown then r.user_id end,
    case when s.shown then p.display_name end,
    case when s.shown then p.username end,
    r.worth, r.local_best, r.flags, r.pavement, r.vehicle, r.note, r.updated_at
  from public.road_ratings r
  join public.profiles p on p.id = r.user_id
  cross join lateral (select private.can_see_details(r.user_id) or private.is_site_admin() as shown) s
  where r.road_id = p_road and r.note is not null and r.note <> ''
    and not private.blocked_between(auth.uid(), r.user_id)
  order by r.updated_at desc
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;


ALTER FUNCTION "public"."road_reviews"("p_road" "text", "p_limit" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."roads_driven"("p_user" "uuid") RETURNS TABLE("road_id" "text", "driven_at" timestamp with time zone)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select r.road_id, r.updated_at from public.road_ratings r
  where r.user_id = p_user and r.drove_it and private.can_see_details(p_user)
  order by r.updated_at desc
  limit 500;
$$;


ALTER FUNCTION "public"."roads_driven"("p_user" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."save_push_subscription"("p_endpoint" "text", "p_p256dh" "text", "p_auth" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then
    raise exception 'sign in and set up a profile first' using errcode = '42501';
  end if;
  if (select count(*) from public.push_subscriptions where user_id = me) >= 10 then
    delete from public.push_subscriptions
    where endpoint = (select endpoint from public.push_subscriptions where user_id = me order by created_at limit 1);
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, me, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = me, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
end;
$$;


ALTER FUNCTION "public"."save_push_subscription"("p_endpoint" "text", "p_p256dh" "text", "p_auth" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."search_people"("q" "text") RETURNS TABLE("id" "uuid", "username" "text", "display_name" "text", "avatar_path" "text", "avatar_preset" "text", "is_private" boolean, "my_follow" "public"."follow_status", "follows_me" boolean, "reason" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  with term as (
    select lower(btrim(q)) as t,
           replace(replace(replace(lower(btrim(q)), '\', '\\'), '%', '\%'), '_', '\_') as e
  )
  select p.id, p.username, p.display_name, p.avatar_path, p.avatar_preset, p.is_private,
         (select f.status from public.follows f where f.follower_id = auth.uid() and f.followee_id = p.id),
         exists (select 1 from public.follows f where f.follower_id = p.id and f.followee_id = auth.uid() and f.status = 'accepted'),
         null::text
  from public.profiles p, term
  where char_length(term.t) >= 2
    and p.id is distinct from auth.uid()
    and not private.blocked_between(auth.uid(), p.id)
    and (p.username like term.e || '%' or lower(p.display_name) like '%' || term.e || '%')
  order by (p.username = term.t) desc, (p.username like term.e || '%') desc, p.display_name
  limit 30;
$$;


ALTER FUNCTION "public"."search_people"("q" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."send_feedback"("p_kind" "text", "p_body" "text", "p_page" "text" DEFAULT NULL::"text", "p_road" "text" DEFAULT NULL::"text", "p_device" "text" DEFAULT NULL::"text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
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
$_$;


ALTER FUNCTION "public"."send_feedback"("p_kind" "text", "p_body" "text", "p_page" "text", "p_road" "text", "p_device" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_event_location"("p_event" "uuid", "p_spot" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  ev public.events%rowtype;
  s public.spots%rowtype;
begin
  select * into ev from public.events where id = p_event;
  if ev.id is null or not private.has_perm(ev.group_id, 'events') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if p_spot is null then
    delete from public.event_locations where event_id = p_event;
    return;
  end if;
  select * into s from public.spots where id = p_spot;
  if s.id is null or not coalesce(
    s.public_status = 'approved'
    or exists (select 1 from public.spot_groups sg where sg.spot_id = s.id and sg.group_id = ev.group_id and sg.status = 'accepted')
    or s.owner_id = auth.uid(),
    false
  ) then
    raise exception 'Pick a public spot, one of this group''s spots, or one of yours.' using errcode = '42501';
  end if;
  -- Same rule as adding a spot to a group: a private group's spot stays out of public groups.
  if (select g.visibility from public.groups g where g.id = ev.group_id) = 'public'
     and s.public_status is distinct from 'approved' and private.spot_in_private_group(s.id) then
    raise exception 'A spot in a private group can''t be a public group''s meet spot.' using errcode = '23514';
  end if;
  insert into public.event_locations (event_id, spot_id, name, kind, category, lat, lng, line, notes)
  values (p_event, s.id, s.name, s.kind, s.category, s.lat, s.lng, s.line, s.description)
  on conflict (event_id) do update set
    spot_id = excluded.spot_id, name = excluded.name, kind = excluded.kind, category = excluded.category,
    lat = excluded.lat, lng = excluded.lng, line = excluded.line, notes = excluded.notes;
end;
$$;


ALTER FUNCTION "public"."set_event_location"("p_event" "uuid", "p_spot" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_event_route"("p_event" "uuid", "p_roads" "jsonb") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  ev public.events%rowtype;
begin
  select * into ev from public.events where id = p_event;
  if ev.id is null or not private.has_perm(ev.group_id, 'events') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_roads, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_roads, '[]'::jsonb)) > 20 then
    raise exception 'A route holds up to 20 roads.' using errcode = '23514';
  end if;
  delete from public.event_roads where event_id = p_event;
  insert into public.event_roads (event_id, position, road_id, name, from_lng, from_lat, to_lng, to_lat, line, miles)
  select p_event, r.n::smallint, r.v ->> 'road_id', left(r.v ->> 'name', 120),
    (r.v -> 'from' ->> 0)::double precision, (r.v -> 'from' ->> 1)::double precision,
    (r.v -> 'to' ->> 0)::double precision, (r.v -> 'to' ->> 1)::double precision,
    r.v ->> 'line', (r.v ->> 'miles')::real
  from jsonb_array_elements(coalesce(p_roads, '[]'::jsonb)) with ordinality as r(v, n);
end;
$$;


ALTER FUNCTION "public"."set_event_route"("p_event" "uuid", "p_roads" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_event_stops"("p_event" "uuid", "p_stops" "jsonb") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  ev public.events%rowtype;
  st jsonb;
  n int := 0;
  s public.spots%rowtype;
  rd public.event_roads%rowtype;
  was public.event_stops[];
  k public.event_stops%rowtype;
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
  select array_agg(e) into was from public.event_stops e where e.event_id = p_event;
  delete from public.event_stops where event_id = p_event;
  for st in select v from jsonb_array_elements(coalesce(p_stops, '[]'::jsonb)) as t(v) loop
    n := n + 1;
    after_n := coalesce((st ->> 'after_road')::int, 0);
    spot := nullif(st ->> 'spot_id', '')::uuid;
    -- A place saved on this meet before, unless another spot was picked since.
    select e.* into k from unnest(was) as e
    where e.position = (st ->> 'kept')::int and e.kind is not null and e.spot_id is not distinct from spot;
    if found then
      insert into public.event_stops (event_id, position, after_road, purpose, at, note, spot_id, name, kind, category, lat, lng)
      values (p_event, n, after_n, st ->> 'purpose', (st ->> 'at')::timestamptz, nullif(btrim(st ->> 'note'), ''),
              k.spot_id, k.name, k.kind, k.category, k.lat, k.lng);
    elsif spot is null then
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


ALTER FUNCTION "public"."set_event_stops"("p_event" "uuid", "p_stops" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_member_role"("p_group" "uuid", "p_user" "uuid", "p_role" "public"."group_role", "p_permissions" "text"[]) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if private.group_role(p_group) is distinct from 'organizer' then
    raise exception 'Only the organizer can change roles.' using errcode = '42501';
  end if;
  if p_user = auth.uid() or p_role = 'organizer' then
    raise exception 'Use hand off to change the organizer.' using errcode = '42501';
  end if;
  update public.group_members
  set role = p_role,
      permissions = case when p_role = 'moderator' then coalesce(p_permissions, '{}') else '{}' end
  where group_id = p_group and user_id = p_user;
  if not found then
    raise exception 'Not a member.' using errcode = 'P0002';
  end if;
end;
$$;


ALTER FUNCTION "public"."set_member_role"("p_group" "uuid", "p_user" "uuid", "p_role" "public"."group_role", "p_permissions" "text"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."start_direct"("p_user" "uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."start_direct"("p_user" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."submit_spot_public"("p_spot" "uuid") RETURNS "public"."spot_public_status"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  s public.spots%rowtype;
  reasons text[];
  result public.spot_public_status;
begin
  select * into s from public.spots where id = p_spot for update;
  if s.id is null or not (s.owner_id = auth.uid() or private.manages_spot(s.id)) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if s.owner_id is distinct from auth.uid() and private.spot_in_private_group(s.id) then
    raise exception 'A road in a private group stays off the public map unless its owner puts it there.' using errcode = '42501';
  end if;
  if s.kind = 'point' then
    raise exception 'Only roads go on the public map.' using errcode = '23514';
  end if;
  if s.public_status in ('approved', 'pending') then
    return s.public_status;
  end if;
  reasons := private.spot_checks(s);
  result := case when cardinality(reasons) = 0 then 'approved'::public.spot_public_status else 'pending'::public.spot_public_status end;
  update public.spots
  set public_status = result, public_note = nullif(array_to_string(reasons, '; '), ''), submitted_at = now(), reviewed_at = null
  where id = p_spot;
  return result;
end;
$$;


ALTER FUNCTION "public"."submit_spot_public"("p_spot" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."suggest_people"() RETURNS TABLE("id" "uuid", "username" "text", "display_name" "text", "avatar_path" "text", "avatar_preset" "text", "is_private" boolean, "my_follow" "public"."follow_status", "follows_me" boolean, "reason" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  with candidates as (
    -- People who follow you that you don't follow back.
    select f.follower_id as person, 'Follows you' as reason, 0 as rank
    from public.follows f
    where f.followee_id = auth.uid() and f.status = 'accepted'
    union all
    -- People in your groups.
    select m2.user_id, 'In ' || g.name, 1
    from public.group_members m1
    join public.group_members m2 on m2.group_id = m1.group_id and m2.user_id <> m1.user_id
    join public.groups g on g.id = m1.group_id
    where m1.user_id = auth.uid()
  ),
  best as (
    select distinct on (person) person, reason, rank from candidates order by person, rank, reason
  )
  select p.id, p.username, p.display_name, p.avatar_path, p.avatar_preset, p.is_private,
         null::public.follow_status,
         exists (select 1 from public.follows f where f.follower_id = p.id and f.followee_id = auth.uid() and f.status = 'accepted'),
         b.reason
  from best b
  join public.profiles p on p.id = b.person
  where auth.uid() is not null
    and not exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.followee_id = p.id)
    and not private.blocked_between(auth.uid(), p.id)
  order by b.rank, p.display_name
  limit 30;
$$;


ALTER FUNCTION "public"."suggest_people"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."sunday_line_people"("p_sunday" "date", "p_area" "text") RETURNS TABLE("going" integer, "me" boolean, "username" "text", "display_name" "text", "avatar_path" "text", "avatar_preset" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  with g as (
    select s.user_id, s.created_at from public.sunday_line_going s
    where s.sunday = p_sunday and s.area = p_area
  ),
  head as (
    select (select count(*)::int from g) as going,
           exists (select 1 from g where g.user_id = auth.uid()) as me
  ),
  shown as (
    select p.username::text, p.display_name::text, p.avatar_path, p.avatar_preset, g.created_at
    from g join public.profiles p on p.id = g.user_id
    where auth.uid() is not null
      and not private.blocked_between(auth.uid(), p.id)
      and (not p.is_private or private.can_see_details(p.id))
    order by g.created_at
    limit 12
  )
  select head.going, head.me, shown.username, shown.display_name, shown.avatar_path, shown.avatar_preset
  from head left join shown on true;
$$;


ALTER FUNCTION "public"."sunday_line_people"("p_sunday" "date", "p_area" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."touch_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;


ALTER FUNCTION "public"."touch_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."transfer_organizer"("p_group" "uuid", "p_user" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if private.group_role(p_group) is distinct from 'organizer' then
    raise exception 'Only the organizer can hand off.' using errcode = '42501';
  end if;
  if p_user = auth.uid() or not exists (select 1 from public.group_members where group_id = p_group and user_id = p_user) then
    raise exception 'Pick another member.' using errcode = 'P0002';
  end if;
  update public.group_members
  set role = 'moderator', permissions = array['approve', 'remove', 'invites', 'events', 'private_events', 'spots']
  where group_id = p_group and user_id = auth.uid();
  update public.group_members set role = 'organizer', permissions = '{}' where group_id = p_group and user_id = p_user;
end;
$$;


ALTER FUNCTION "public"."transfer_organizer"("p_group" "uuid", "p_user" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trusted_checkers"("p_ids" "uuid"[]) RETURNS SETOF "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select u from unnest(p_ids[1:100]) as u
  where (select trusted from public.rep_summary(u));
$$;


ALTER FUNCTION "public"."trusted_checkers"("p_ids" "uuid"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."unread_count"() RETURNS bigint
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce(sum(unread), 0)::bigint from public.my_conversations();
$$;


ALTER FUNCTION "public"."unread_count"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."unread_notifications"() RETURNS integer
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$ select count(*)::int from public.notifications where user_id = auth.uid() and read_at is null; $$;


ALTER FUNCTION "public"."unread_notifications"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."vote_heads_up"("p_id" "uuid", "p_still_there" boolean) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid uuid := auth.uid();
  h public.heads_ups;
begin
  if uid is null or not exists (select 1 from public.profiles where id = uid) then
    raise exception 'sign in and set up a profile first' using errcode = '42501';
  end if;
  select * into h from public.heads_ups where id = p_id and expires_at > now();
  if h is null then return; end if;
  if not p_still_there and h.created_by = uid then
    update public.heads_ups set expires_at = now() where id = p_id;
    return;
  end if;
  insert into public.heads_up_votes (heads_up_id, user_id, still_there) values (p_id, uid, p_still_there)
  on conflict (heads_up_id, user_id) do update set still_there = excluded.still_there, voted_at = now();
  if p_still_there then
    update public.heads_ups set expires_at = greatest(expires_at, now() + private.heads_up_life(kind)) where id = p_id;
  elsif (select count(*) from public.heads_up_votes where heads_up_id = p_id and not still_there) >= 2 then
    update public.heads_ups set expires_at = now() where id = p_id;
  end if;
end;
$$;


ALTER FUNCTION "public"."vote_heads_up"("p_id" "uuid", "p_still_there" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."withdraw_spot_public"("p_spot" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not exists (select 1 from public.spots where id = p_spot and (owner_id = auth.uid() or private.manages_spot(id))) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  update public.spots set public_status = 'none', public_note = null, submitted_at = null, reviewed_at = null where id = p_spot;
end;
$$;


ALTER FUNCTION "public"."withdraw_spot_public"("p_spot" "uuid") OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "private"."app_settings" (
    "key" "text" NOT NULL,
    "value" "text" NOT NULL
);


ALTER TABLE "private"."app_settings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "private"."blocked_words" (
    "word" "text" NOT NULL
);


ALTER TABLE "private"."blocked_words" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "private"."feedback" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "kind" "text" NOT NULL,
    "body" "text" NOT NULL,
    "user_id" "uuid",
    "page" "text",
    "road_id" "text",
    "device" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "done_at" timestamp with time zone,
    CONSTRAINT "feedback_body_check" CHECK ((("char_length"("body") >= 3) AND ("char_length"("body") <= 2000))),
    CONSTRAINT "feedback_device_check" CHECK (("char_length"("device") <= 80)),
    CONSTRAINT "feedback_kind_check" CHECK (("kind" = ANY (ARRAY['bug'::"text", 'idea'::"text", 'other'::"text"]))),
    CONSTRAINT "feedback_page_check" CHECK (("page" ~ '^[a-z]{1,20}$'::"text")),
    CONSTRAINT "feedback_road_id_check" CHECK (("road_id" ~ '^[a-f0-9]{12}$'::"text"))
);


ALTER TABLE "private"."feedback" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "private"."group_removals" (
    "group_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "removed_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "private"."group_removals" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "private"."invite_tokens" (
    "invite_id" "uuid" NOT NULL,
    "token_hash" "bytea" NOT NULL
);


ALTER TABLE "private"."invite_tokens" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "private"."notify_log" (
    "user_id" "uuid" NOT NULL,
    "actor_id" "uuid" NOT NULL,
    "kind" "text" NOT NULL,
    "about" "uuid" NOT NULL,
    "since" timestamp with time zone DEFAULT "now"() NOT NULL,
    "n" integer DEFAULT 1 NOT NULL
);


ALTER TABLE "private"."notify_log" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "private"."page_views" (
    "day" "date" NOT NULL,
    "page" "text" NOT NULL,
    "views" integer DEFAULT 0 NOT NULL
);


ALTER TABLE "private"."page_views" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "private"."page_views_hourly" (
    "hour" timestamp without time zone NOT NULL,
    "page" "text" NOT NULL,
    "views" integer DEFAULT 0 NOT NULL
);


ALTER TABLE "private"."page_views_hourly" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "private"."road_check_flaggers" (
    "road_id" "text" NOT NULL,
    "kind" "text" NOT NULL,
    "user_id" "uuid" NOT NULL
);


ALTER TABLE "private"."road_check_flaggers" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "private"."road_views" (
    "day" "date" NOT NULL,
    "road_id" "text" NOT NULL,
    "views" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "road_views_road_id_check" CHECK (("road_id" ~ '^[a-f0-9]{12}$'::"text"))
);


ALTER TABLE "private"."road_views" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "private"."site_admins" (
    "user_id" "uuid" NOT NULL
);


ALTER TABLE "private"."site_admins" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "private"."traffic_alerts" (
    "told_at" timestamp with time zone NOT NULL,
    "visits" integer NOT NULL
);


ALTER TABLE "private"."traffic_alerts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."blocks" (
    "blocker_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "blocked_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "blocks_check" CHECK (("blocker_id" <> "blocked_id"))
);


ALTER TABLE "public"."blocks" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."conversation_members" (
    "conversation_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "last_read_at" timestamp with time zone,
    "joined_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "pending" boolean DEFAULT false NOT NULL
);


ALTER TABLE "public"."conversation_members" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."conversations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "kind" "public"."conversation_kind" NOT NULL,
    "group_id" "uuid",
    "direct_key" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "last_message_at" timestamp with time zone,
    "started_by" "uuid",
    CONSTRAINT "conversations_check" CHECK ((("kind" = 'group'::"public"."conversation_kind") = ("group_id" IS NOT NULL))),
    CONSTRAINT "conversations_check1" CHECK ((("kind" = 'direct'::"public"."conversation_kind") = ("direct_key" IS NOT NULL)))
);


ALTER TABLE "public"."conversations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."event_locations" (
    "event_id" "uuid" NOT NULL,
    "spot_id" "uuid",
    "name" "text" NOT NULL,
    "kind" "public"."spot_kind" NOT NULL,
    "category" "public"."spot_category",
    "lat" double precision NOT NULL,
    "lng" double precision NOT NULL,
    "line" "text",
    "notes" "text"
);


ALTER TABLE "public"."event_locations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."event_roads" (
    "event_id" "uuid" NOT NULL,
    "position" smallint NOT NULL,
    "road_id" "text" NOT NULL,
    "name" "text" NOT NULL,
    "from_lng" double precision NOT NULL,
    "from_lat" double precision NOT NULL,
    "to_lng" double precision NOT NULL,
    "to_lat" double precision NOT NULL,
    "line" "text",
    "miles" real,
    CONSTRAINT "event_roads_from_lat_check" CHECK ((("from_lat" >= ('-90'::integer)::double precision) AND ("from_lat" <= (90)::double precision))),
    CONSTRAINT "event_roads_from_lng_check" CHECK ((("from_lng" >= ('-180'::integer)::double precision) AND ("from_lng" <= (180)::double precision))),
    CONSTRAINT "event_roads_line_check" CHECK (("char_length"("line") <= 20000)),
    CONSTRAINT "event_roads_miles_check" CHECK (("miles" >= (0)::double precision)),
    CONSTRAINT "event_roads_name_check" CHECK ((("char_length"("name") >= 1) AND ("char_length"("name") <= 120))),
    CONSTRAINT "event_roads_position_check" CHECK ((("position" >= 1) AND ("position" <= 20))),
    CONSTRAINT "event_roads_road_id_check" CHECK (("road_id" ~ '^[a-f0-9]{12}$'::"text")),
    CONSTRAINT "event_roads_to_lat_check" CHECK ((("to_lat" >= ('-90'::integer)::double precision) AND ("to_lat" <= (90)::double precision))),
    CONSTRAINT "event_roads_to_lng_check" CHECK ((("to_lng" >= ('-180'::integer)::double precision) AND ("to_lng" <= (180)::double precision)))
);


ALTER TABLE "public"."event_roads" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."event_rsvps" (
    "event_id" "uuid" NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "status" "text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "event_rsvps_status_check" CHECK (("status" = ANY (ARRAY['going'::"text", 'maybe'::"text", 'no'::"text"])))
);


ALTER TABLE "public"."event_rsvps" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."event_stops" (
    "event_id" "uuid" NOT NULL,
    "position" smallint NOT NULL,
    "after_road" smallint NOT NULL,
    "purpose" "text" NOT NULL,
    "at" timestamp with time zone,
    "note" "text",
    "spot_id" "uuid",
    "name" "text" NOT NULL,
    "kind" "public"."spot_kind",
    "category" "public"."spot_category",
    "lat" double precision NOT NULL,
    "lng" double precision NOT NULL,
    CONSTRAINT "event_stops_after_road_check" CHECK ((("after_road" >= 0) AND ("after_road" <= 20))),
    CONSTRAINT "event_stops_lat_check" CHECK ((("lat" >= ('-90'::integer)::double precision) AND ("lat" <= (90)::double precision))),
    CONSTRAINT "event_stops_lng_check" CHECK ((("lng" >= ('-180'::integer)::double precision) AND ("lng" <= (180)::double precision))),
    CONSTRAINT "event_stops_name_check" CHECK ((("char_length"("name") >= 1) AND ("char_length"("name") <= 140))),
    CONSTRAINT "event_stops_note_check" CHECK (("char_length"("note") <= 200)),
    CONSTRAINT "event_stops_position_check" CHECK ((("position" >= 1) AND ("position" <= 10))),
    CONSTRAINT "event_stops_purpose_check" CHECK (("purpose" = ANY (ARRAY['regroup'::"text", 'meet'::"text", 'food'::"text", 'fuel'::"text", 'finish'::"text", 'other'::"text"])))
);


ALTER TABLE "public"."event_stops" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."follows" (
    "follower_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "followee_id" "uuid" NOT NULL,
    "status" "public"."follow_status" DEFAULT 'pending'::"public"."follow_status" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "follows_check" CHECK (("follower_id" <> "followee_id"))
);


ALTER TABLE "public"."follows" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."group_invites" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "group_id" "uuid" NOT NULL,
    "created_by" "uuid",
    "label" "text",
    "expires_at" timestamp with time zone,
    "max_uses" integer,
    "use_count" integer DEFAULT 0 NOT NULL,
    "revoked_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "group_invites_label_check" CHECK (("char_length"("label") <= 60)),
    CONSTRAINT "group_invites_max_uses_check" CHECK ((("max_uses" >= 1) AND ("max_uses" <= 10000)))
);


ALTER TABLE "public"."group_invites" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."group_member_invites" (
    "group_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "invited_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."group_member_invites" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."group_members" (
    "group_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "role" "public"."group_role" DEFAULT 'member'::"public"."group_role" NOT NULL,
    "permissions" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "joined_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "sees_from" timestamp with time zone,
    CONSTRAINT "group_members_permissions_check" CHECK (("permissions" <@ ARRAY['approve'::"text", 'remove'::"text", 'invites'::"text", 'events'::"text", 'private_events'::"text", 'spots'::"text"]))
);


ALTER TABLE "public"."group_members" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."groups" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "short_id" "text" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "home_area" "text",
    "visibility" "public"."group_visibility" DEFAULT 'public'::"public"."group_visibility" NOT NULL,
    "join_policy" "public"."group_join_policy" DEFAULT 'request'::"public"."group_join_policy" NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "avatar_path" "text",
    "avatar_source_path" "text",
    "avatar_crop" "jsonb",
    "banner_path" "text",
    "banner_source_path" "text",
    "banner_crop" "jsonb",
    "color" smallint NOT NULL,
    "went_public_at" timestamp with time zone,
    CONSTRAINT "group_pictures_in_group_folder" CHECK ((((((COALESCE("avatar_path", ''::"text") || COALESCE("avatar_source_path", ''::"text")) || COALESCE("banner_path", ''::"text")) || COALESCE("banner_source_path", ''::"text")) = ''::"text") OR ((("avatar_path" IS NULL) OR ("avatar_path" ~ (('^'::"text" || ("id")::"text") || '/[A-Za-z0-9_.-]{1,80}$'::"text"))) AND (("avatar_source_path" IS NULL) OR ("avatar_source_path" ~ (('^'::"text" || ("id")::"text") || '/source-[A-Za-z0-9_.-]{1,80}$'::"text"))) AND (("banner_path" IS NULL) OR ("banner_path" ~ (('^'::"text" || ("id")::"text") || '/[A-Za-z0-9_.-]{1,80}$'::"text"))) AND (("banner_source_path" IS NULL) OR ("banner_source_path" ~ (('^'::"text" || ("id")::"text") || '/source-[A-Za-z0-9_.-]{1,80}$'::"text")))))),
    CONSTRAINT "groups_avatar_crop_check" CHECK ((("avatar_crop" IS NULL) OR ("jsonb_typeof"("avatar_crop") = 'object'::"text"))),
    CONSTRAINT "groups_banner_crop_check" CHECK ((("banner_crop" IS NULL) OR ("jsonb_typeof"("banner_crop") = 'object'::"text"))),
    CONSTRAINT "groups_color_check" CHECK ((("color" >= 0) AND ("color" <= 6))),
    CONSTRAINT "groups_description_check" CHECK (("char_length"("description") <= 1000)),
    CONSTRAINT "groups_home_area_check" CHECK (("char_length"("home_area") <= 80)),
    CONSTRAINT "groups_name_check" CHECK ((("char_length"("btrim"("name")) >= 3) AND ("char_length"("btrim"("name")) <= 60)))
);


ALTER TABLE "public"."groups" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."heads_up_votes" (
    "heads_up_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "still_there" boolean NOT NULL,
    "voted_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."heads_up_votes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."heads_ups" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "kind" "text" NOT NULL,
    "lng" double precision NOT NULL,
    "lat" double precision NOT NULL,
    "note" "text",
    "created_by" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    CONSTRAINT "heads_ups_kind_check" CHECK (("kind" = ANY (ARRAY['police'::"text", 'crash'::"text", 'stalled'::"text", 'debris'::"text", 'spill'::"text", 'animal'::"text", 'work'::"text", 'flooding'::"text"]))),
    CONSTRAINT "heads_ups_lat_check" CHECK ((("lat" >= (15)::double precision) AND ("lat" <= (72)::double precision))),
    CONSTRAINT "heads_ups_lng_check" CHECK ((("lng" >= ('-180'::integer)::double precision) AND ("lng" <= ('-60'::integer)::double precision))),
    CONSTRAINT "heads_ups_note_check" CHECK (("char_length"("note") <= 120))
);


ALTER TABLE "public"."heads_ups" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."join_requests" (
    "group_id" "uuid" NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "message" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "join_requests_message_check" CHECK (("char_length"("message") <= 300))
);


ALTER TABLE "public"."join_requests" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."notifications" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "kind" "text" NOT NULL,
    "actor_id" "uuid",
    "group_id" "uuid",
    "event_id" "uuid",
    "spot_id" "uuid",
    "conversation_id" "uuid",
    "road_id" "text",
    "title" "text",
    "detail" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "read_at" timestamp with time zone,
    "pushed_at" timestamp with time zone,
    CONSTRAINT "notifications_kind_check" CHECK (("kind" = ANY (ARRAY['follow_request'::"text", 'new_follower'::"text", 'follow_accepted'::"text", 'group_invite'::"text", 'join_request'::"text", 'join_approved'::"text", 'event_new'::"text", 'event_changed'::"text", 'event_cancelled'::"text", 'event_soon'::"text", 'event_location'::"text", 'message'::"text", 'mention'::"text", 'road_scored'::"text", 'spot_reviewed'::"text", 'group_spot_proposed'::"text", 'group_spot_accepted'::"text", 'road_check_helped'::"text", 'admin_road_check'::"text", 'admin_spot_review'::"text", 'admin_activity'::"text", 'admin_feedback'::"text", 'admin_traffic'::"text", 'heads_up_on_road'::"text", 'sunday_line'::"text"]))),
    CONSTRAINT "notifications_road_id_check" CHECK (("road_id" ~ '^[a-f0-9]{12}$'::"text"))
);


ALTER TABLE "public"."notifications" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."profile_media" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "path" "text" NOT NULL,
    "kind" "public"."media_kind" NOT NULL,
    "caption" "text",
    "sort" smallint DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "media_in_own_folder" CHECK (("path" ~ (('^'::"text" || ("user_id")::"text") || '/[A-Za-z0-9_.-]{1,80}$'::"text"))),
    CONSTRAINT "profile_media_caption_check" CHECK (("char_length"("caption") <= 200))
);


ALTER TABLE "public"."profile_media" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."profile_spot_groups" (
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "group_id" "uuid" NOT NULL
);


ALTER TABLE "public"."profile_spot_groups" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."profiles" (
    "id" "uuid" NOT NULL,
    "display_name" "text" NOT NULL,
    "terms_accepted_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "username" "text" NOT NULL,
    "bio" "text",
    "avatar_path" "text",
    "avatar_preset" "text",
    "banner_path" "text",
    "is_private" boolean DEFAULT false NOT NULL,
    "avatar_source_path" "text",
    "avatar_crop" "jsonb",
    "banner_source_path" "text",
    "banner_crop" "jsonb",
    "dm_policy" "public"."dm_policy" DEFAULT 'everyone'::"public"."dm_policy" NOT NULL,
    "spots_display" "public"."spots_display" DEFAULT 'selected'::"public"."spots_display" NOT NULL,
    CONSTRAINT "avatar_in_own_folder" CHECK ((("avatar_path" IS NULL) OR ("avatar_path" ~ (('^'::"text" || ("id")::"text") || '/[A-Za-z0-9_.-]{1,80}$'::"text")))),
    CONSTRAINT "avatar_source_own_folder" CHECK ((("avatar_source_path" IS NULL) OR ("avatar_source_path" ~ (('^'::"text" || ("id")::"text") || '/source-[A-Za-z0-9_.-]{1,80}$'::"text")))),
    CONSTRAINT "banner_in_own_folder" CHECK ((("banner_path" IS NULL) OR ("banner_path" ~ (('^'::"text" || ("id")::"text") || '/[A-Za-z0-9_.-]{1,80}$'::"text")))),
    CONSTRAINT "banner_source_own_folder" CHECK ((("banner_source_path" IS NULL) OR ("banner_source_path" ~ (('^'::"text" || ("id")::"text") || '/source-[A-Za-z0-9_.-]{1,80}$'::"text")))),
    CONSTRAINT "profiles_avatar_crop_check" CHECK ((("avatar_crop" IS NULL) OR ("jsonb_typeof"("avatar_crop") = 'object'::"text"))),
    CONSTRAINT "profiles_avatar_preset_check" CHECK ((("avatar_preset" ~ '^[a-z_]{3,20}-[a-z]{3,10}$'::"text") OR ("avatar_preset" ~ '^lib:[a-z0-9-]{2,60}$'::"text"))),
    CONSTRAINT "profiles_banner_crop_check" CHECK ((("banner_crop" IS NULL) OR ("jsonb_typeof"("banner_crop") = 'object'::"text"))),
    CONSTRAINT "profiles_bio_check" CHECK (("char_length"("bio") <= 300)),
    CONSTRAINT "profiles_display_name_check" CHECK ((("char_length"("btrim"("display_name")) >= 2) AND ("char_length"("btrim"("display_name")) <= 40))),
    CONSTRAINT "username_format" CHECK (("username" ~ '^[a-z0-9_]{3,20}$'::"text")),
    CONSTRAINT "username_not_allowed" CHECK ((NOT "private"."username_has_slur"("username"))),
    CONSTRAINT "username_not_reserved" CHECK (("username" <> ALL (ARRAY['admin'::"text", 'administrator'::"text", 'support'::"text", 'help'::"text", 'sundayline'::"text", 'sunday_line'::"text", 'official'::"text", 'staff'::"text", 'mod'::"text", 'moderator'::"text", 'root'::"text", 'system'::"text", 'api'::"text", 'about'::"text", 'me'::"text", 'signin'::"text", 'settings'::"text", 'null'::"text", 'undefined'::"text"])))
);


ALTER TABLE "public"."profiles" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."push_subscriptions" (
    "endpoint" "text" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "p256dh" "text" NOT NULL,
    "auth" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "push_endpoint_known_service" CHECK (("endpoint" ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'::"text")),
    CONSTRAINT "push_subscriptions_auth_check" CHECK (("char_length"("auth") <= 100)),
    CONSTRAINT "push_subscriptions_endpoint_check" CHECK ((("endpoint" ~ '^https://'::"text") AND ("char_length"("endpoint") <= 1000))),
    CONSTRAINT "push_subscriptions_p256dh_check" CHECK (("char_length"("p256dh") <= 200))
);


ALTER TABLE "public"."push_subscriptions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."rep_events" (
    "user_id" "uuid" NOT NULL,
    "road_id" "text" NOT NULL,
    "kind" "text" NOT NULL,
    "outcome" "text" NOT NULL,
    "points" smallint NOT NULL,
    "decided_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "rep_events_outcome_check" CHECK (("outcome" = ANY (ARRAY['confirmed'::"text", 'dismissed'::"text"]))),
    CONSTRAINT "rep_events_road_id_check" CHECK (("road_id" ~ '^[a-f0-9]{12}$'::"text"))
);


ALTER TABLE "public"."rep_events" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."road_checks" (
    "road_id" "text" NOT NULL,
    "kind" "text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "flagged_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "decided_at" timestamp with time zone,
    "points" smallint,
    CONSTRAINT "road_checks_kind_check" CHECK (("kind" = ANY (ARRAY['gravel'::"text", 'private'::"text", 'closed'::"text", 'rough'::"text", 'paved'::"text"]))),
    CONSTRAINT "road_checks_points_check" CHECK ((("points" >= 1) AND ("points" <= 40))),
    CONSTRAINT "road_checks_road_id_check" CHECK (("road_id" ~ '^[a-f0-9]{12}$'::"text")),
    CONSTRAINT "road_checks_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'accepted'::"text", 'dismissed'::"text"])))
);


ALTER TABLE "public"."road_checks" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."road_ratings" (
    "road_id" "text" NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "pavement" "public"."pavement_condition",
    "traffic" "public"."traffic_level",
    "vehicle" "public"."vehicle_kind",
    "drove_it" boolean DEFAULT false NOT NULL,
    "note" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "worth" smallint,
    "local_best" boolean DEFAULT false NOT NULL,
    "flags" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "flag_times" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    CONSTRAINT "rating_says_something" CHECK ((("worth" IS NOT NULL) OR "local_best" OR ("pavement" IS NOT NULL) OR ("traffic" IS NOT NULL) OR "drove_it" OR ("cardinality"("flags") > 0) OR (NULLIF("btrim"("note"), ''::"text") IS NOT NULL))),
    CONSTRAINT "road_ratings_flags_check" CHECK ((("flags" <@ ARRAY['gravel'::"text", 'private'::"text", 'closed'::"text", 'police'::"text", 'paved'::"text"]) AND ("cardinality"("flags") <= 5))),
    CONSTRAINT "road_ratings_note_check" CHECK (("char_length"("note") <= 500)),
    CONSTRAINT "road_ratings_road_id_check" CHECK (("road_id" ~ '^[a-f0-9]{12}$'::"text")),
    CONSTRAINT "road_ratings_worth_check" CHECK ((("worth" >= 1) AND ("worth" <= 4)))
);


ALTER TABLE "public"."road_ratings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."speed_reports" (
    "road_id" "text" NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "posted_limit" smallint NOT NULL,
    "reported_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "speed_reports_posted_limit_check" CHECK (((("posted_limit" >= 5) AND ("posted_limit" <= 85)) AND ((("posted_limit")::integer % 5) = 0))),
    CONSTRAINT "speed_reports_road_id_check" CHECK (("road_id" ~ '^[a-f0-9]{12}$'::"text"))
);


ALTER TABLE "public"."speed_reports" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."road_community" WITH ("security_invoker"='false') AS
 WITH "r" AS (
         SELECT "road_ratings"."road_id",
            "count"(*) AS "ratings",
            "count"("road_ratings"."worth") AS "worth_count",
            "count"(*) FILTER (WHERE ("road_ratings"."worth" = 1)) AS "worth_skip",
            "count"(*) FILTER (WHERE ("road_ratings"."worth" = 2)) AS "worth_nearby",
            "count"(*) FILTER (WHERE ("road_ratings"."worth" = 3)) AS "worth_detour",
            "count"(*) FILTER (WHERE ("road_ratings"."worth" = 4)) AS "worth_trip",
            "count"(*) FILTER (WHERE "road_ratings"."local_best") AS "local_best",
            "count"(*) FILTER (WHERE "road_ratings"."drove_it") AS "drove_count",
            "count"(*) FILTER (WHERE ("road_ratings"."pavement" = 'smooth'::"public"."pavement_condition")) AS "pavement_smooth",
            "count"(*) FILTER (WHERE ("road_ratings"."pavement" = 'patchy'::"public"."pavement_condition")) AS "pavement_patchy",
            "count"(*) FILTER (WHERE ("road_ratings"."pavement" = 'rough'::"public"."pavement_condition")) AS "pavement_rough",
            "count"(*) FILTER (WHERE ("road_ratings"."pavement" = 'loose_gravel'::"public"."pavement_condition")) AS "pavement_loose_gravel",
            "count"(*) FILTER (WHERE ("road_ratings"."traffic" = 'empty'::"public"."traffic_level")) AS "traffic_empty",
            "count"(*) FILTER (WHERE ("road_ratings"."traffic" = 'light'::"public"."traffic_level")) AS "traffic_light",
            "count"(*) FILTER (WHERE ("road_ratings"."traffic" = 'busy'::"public"."traffic_level")) AS "traffic_busy",
            "count"(*) FILTER (WHERE ("road_ratings"."vehicle" = 'car'::"public"."vehicle_kind")) AS "by_car",
            "count"(*) FILTER (WHERE ("road_ratings"."vehicle" = 'motorcycle'::"public"."vehicle_kind")) AS "by_motorcycle",
            "count"(*) FILTER (WHERE ('gravel'::"text" = ANY ("road_ratings"."flags"))) AS "flag_gravel",
            "count"(*) FILTER (WHERE ('private'::"text" = ANY ("road_ratings"."flags"))) AS "flag_private",
            "count"(*) FILTER (WHERE ('closed'::"text" = ANY ("road_ratings"."flags"))) AS "flag_closed",
            "count"(*) FILTER (WHERE ('police'::"text" = ANY ("road_ratings"."flags"))) AS "flag_police",
            "count"(*) FILTER (WHERE ('paved'::"text" = ANY ("road_ratings"."flags"))) AS "flag_paved"
           FROM "public"."road_ratings"
          GROUP BY "road_ratings"."road_id"
        ), "s" AS (
         SELECT "speed_reports"."road_id",
            "speed_reports"."posted_limit",
            "count"(*) AS "reports",
            "row_number"() OVER (PARTITION BY "speed_reports"."road_id" ORDER BY ("count"(*)) DESC, "speed_reports"."posted_limit") AS "rank"
           FROM "public"."speed_reports"
          GROUP BY "speed_reports"."road_id", "speed_reports"."posted_limit"
        )
 SELECT COALESCE("r"."road_id", "s"."road_id") AS "road_id",
    COALESCE("r"."ratings", (0)::bigint) AS "ratings",
    COALESCE("r"."worth_count", (0)::bigint) AS "worth_count",
    COALESCE("r"."worth_skip", (0)::bigint) AS "worth_skip",
    COALESCE("r"."worth_nearby", (0)::bigint) AS "worth_nearby",
    COALESCE("r"."worth_detour", (0)::bigint) AS "worth_detour",
    COALESCE("r"."worth_trip", (0)::bigint) AS "worth_trip",
    COALESCE("r"."local_best", (0)::bigint) AS "local_best",
    COALESCE("r"."drove_count", (0)::bigint) AS "drove_count",
    COALESCE("r"."pavement_smooth", (0)::bigint) AS "pavement_smooth",
    COALESCE("r"."pavement_patchy", (0)::bigint) AS "pavement_patchy",
    COALESCE("r"."pavement_rough", (0)::bigint) AS "pavement_rough",
    COALESCE("r"."pavement_loose_gravel", (0)::bigint) AS "pavement_loose_gravel",
    COALESCE("r"."traffic_empty", (0)::bigint) AS "traffic_empty",
    COALESCE("r"."traffic_light", (0)::bigint) AS "traffic_light",
    COALESCE("r"."traffic_busy", (0)::bigint) AS "traffic_busy",
    COALESCE("r"."by_car", (0)::bigint) AS "by_car",
    COALESCE("r"."by_motorcycle", (0)::bigint) AS "by_motorcycle",
    COALESCE("r"."flag_gravel", (0)::bigint) AS "flag_gravel",
    COALESCE("r"."flag_private", (0)::bigint) AS "flag_private",
    COALESCE("r"."flag_closed", (0)::bigint) AS "flag_closed",
    COALESCE("r"."flag_police", (0)::bigint) AS "flag_police",
        CASE
            WHEN ("s"."reports" >= 2) THEN "s"."posted_limit"
            ELSE NULL::smallint
        END AS "reported_limit",
    COALESCE("s"."reports", (0)::bigint) AS "reported_limit_count",
    COALESCE("r"."flag_paved", (0)::bigint) AS "flag_paved"
   FROM ("r"
     FULL JOIN ( SELECT "s_1"."road_id",
            "s_1"."posted_limit",
            "s_1"."reports",
            "s_1"."rank"
           FROM "s" "s_1"
          WHERE ("s_1"."rank" = 1)) "s" ON (("s"."road_id" = "r"."road_id")));


ALTER VIEW "public"."road_community" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."road_photos" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "road_id" "text" NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "path" "text" NOT NULL,
    "caption" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "road_photo_path" CHECK (("path" ~ '^road/[0-9a-f-]{36}\.(webp|jpg)$'::"text")),
    CONSTRAINT "road_photos_caption_check" CHECK ((("caption" IS NULL) OR (("char_length"("btrim"("caption")) >= 1) AND ("char_length"("btrim"("caption")) <= 140)))),
    CONSTRAINT "road_photos_road_id_check" CHECK (("road_id" ~ '^[a-f0-9]{12}$'::"text"))
);


ALTER TABLE "public"."road_photos" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."road_scores" (
    "spot_id" "uuid" NOT NULL,
    "status" "public"."score_status" DEFAULT 'queued'::"public"."score_status" NOT NULL,
    "requested_by" "uuid" DEFAULT "auth"."uid"(),
    "requested_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "started_at" timestamp with time zone,
    "scored_at" timestamp with time zone,
    "attempts" integer DEFAULT 0 NOT NULL,
    "scores" "jsonb",
    "details" "jsonb",
    "note" "text"
);


ALTER TABLE "public"."road_scores" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."spot_groups" (
    "spot_id" "uuid" NOT NULL,
    "group_id" "uuid" NOT NULL,
    "status" "public"."spot_group_status" NOT NULL,
    "added_by" "uuid" DEFAULT "auth"."uid"(),
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."spot_groups" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."sunday_line_going" (
    "sunday" "date" NOT NULL,
    "area" "text" NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "sunday_line_going_area_check" CHECK (("area" ~ '^-?[0-9]{1,2}_-?[0-9]{1,3}$'::"text")),
    CONSTRAINT "sunday_line_going_sunday_check" CHECK ((EXTRACT("dow" FROM "sunday") = (0)::numeric))
);


ALTER TABLE "public"."sunday_line_going" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."sunday_line_reminders" (
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "last_sunday" "date"
);


ALTER TABLE "public"."sunday_line_reminders" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."truth_ratings" (
    "road_id" "text" NOT NULL,
    "twisty" smallint,
    "speed" smallint,
    "pavement" smallint,
    "flow" smallint,
    "overall" smallint,
    "note" "text",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "truth_ratings_flow_check" CHECK ((("flow" >= 1) AND ("flow" <= 5))),
    CONSTRAINT "truth_ratings_note_check" CHECK (("char_length"("note") <= 500)),
    CONSTRAINT "truth_ratings_overall_check" CHECK ((("overall" >= 1) AND ("overall" <= 5))),
    CONSTRAINT "truth_ratings_pavement_check" CHECK ((("pavement" >= 1) AND ("pavement" <= 5))),
    CONSTRAINT "truth_ratings_road_id_check" CHECK (("road_id" ~ '^[a-f0-9]{12}$'::"text")),
    CONSTRAINT "truth_ratings_speed_check" CHECK ((("speed" >= 1) AND ("speed" <= 5))),
    CONSTRAINT "truth_ratings_twisty_check" CHECK ((("twisty" >= 1) AND ("twisty" <= 5)))
);


ALTER TABLE "public"."truth_ratings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."vehicle_photos" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "vehicle_id" "uuid" NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "path" "text" NOT NULL,
    "sort" smallint DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "vehicle_photo_path_own_folder" CHECK (("path" ~ (('^'::"text" || ("user_id")::"text") || '/[A-Za-z0-9_.-]{1,80}$'::"text")))
);


ALTER TABLE "public"."vehicle_photos" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."vehicles" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "kind" "public"."vehicle_kind" DEFAULT 'car'::"public"."vehicle_kind" NOT NULL,
    "year" smallint,
    "make" "text",
    "model" "text" NOT NULL,
    "sort" smallint DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "note" "text",
    CONSTRAINT "vehicles_make_check" CHECK ((("char_length"("btrim"("make")) >= 1) AND ("char_length"("btrim"("make")) <= 40))),
    CONSTRAINT "vehicles_model_check" CHECK ((("char_length"("btrim"("model")) >= 1) AND ("char_length"("btrim"("model")) <= 60))),
    CONSTRAINT "vehicles_note_check" CHECK ((("note" IS NULL) OR (("char_length"("btrim"("note")) >= 1) AND ("char_length"("btrim"("note")) <= 280)))),
    CONSTRAINT "vehicles_year_check" CHECK ((("year" >= 1885) AND ("year" <= 2100)))
);


ALTER TABLE "public"."vehicles" OWNER TO "postgres";


ALTER TABLE ONLY "private"."app_settings"
    ADD CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key");



ALTER TABLE ONLY "private"."blocked_words"
    ADD CONSTRAINT "blocked_words_pkey" PRIMARY KEY ("word");



ALTER TABLE ONLY "private"."feedback"
    ADD CONSTRAINT "feedback_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "private"."group_removals"
    ADD CONSTRAINT "group_removals_pkey" PRIMARY KEY ("group_id", "user_id");



ALTER TABLE ONLY "private"."invite_tokens"
    ADD CONSTRAINT "invite_tokens_pkey" PRIMARY KEY ("invite_id");



ALTER TABLE ONLY "private"."invite_tokens"
    ADD CONSTRAINT "invite_tokens_token_hash_key" UNIQUE ("token_hash");



ALTER TABLE ONLY "private"."notify_log"
    ADD CONSTRAINT "notify_log_pkey" PRIMARY KEY ("user_id", "actor_id", "kind", "about");



ALTER TABLE ONLY "private"."page_views_hourly"
    ADD CONSTRAINT "page_views_hourly_pkey" PRIMARY KEY ("hour", "page");



ALTER TABLE ONLY "private"."page_views"
    ADD CONSTRAINT "page_views_pkey" PRIMARY KEY ("day", "page");



ALTER TABLE ONLY "private"."road_check_flaggers"
    ADD CONSTRAINT "road_check_flaggers_pkey" PRIMARY KEY ("road_id", "kind", "user_id");



ALTER TABLE ONLY "private"."road_views"
    ADD CONSTRAINT "road_views_pkey" PRIMARY KEY ("day", "road_id");



ALTER TABLE ONLY "private"."site_admins"
    ADD CONSTRAINT "site_admins_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "private"."traffic_alerts"
    ADD CONSTRAINT "traffic_alerts_pkey" PRIMARY KEY ("told_at");



ALTER TABLE ONLY "public"."blocks"
    ADD CONSTRAINT "blocks_pkey" PRIMARY KEY ("blocker_id", "blocked_id");



ALTER TABLE ONLY "public"."conversation_members"
    ADD CONSTRAINT "conversation_members_pkey" PRIMARY KEY ("conversation_id", "user_id");



ALTER TABLE ONLY "public"."conversations"
    ADD CONSTRAINT "conversations_direct_key_key" UNIQUE ("direct_key");



ALTER TABLE ONLY "public"."conversations"
    ADD CONSTRAINT "conversations_group_id_key" UNIQUE ("group_id");



ALTER TABLE ONLY "public"."conversations"
    ADD CONSTRAINT "conversations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."event_locations"
    ADD CONSTRAINT "event_locations_pkey" PRIMARY KEY ("event_id");



ALTER TABLE ONLY "public"."event_roads"
    ADD CONSTRAINT "event_roads_pkey" PRIMARY KEY ("event_id", "position");



ALTER TABLE ONLY "public"."event_rsvps"
    ADD CONSTRAINT "event_rsvps_pkey" PRIMARY KEY ("event_id", "user_id");



ALTER TABLE ONLY "public"."event_stops"
    ADD CONSTRAINT "event_stops_pkey" PRIMARY KEY ("event_id", "position");



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."follows"
    ADD CONSTRAINT "follows_pkey" PRIMARY KEY ("follower_id", "followee_id");



ALTER TABLE ONLY "public"."group_invites"
    ADD CONSTRAINT "group_invites_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."group_member_invites"
    ADD CONSTRAINT "group_member_invites_pkey" PRIMARY KEY ("group_id", "user_id");



ALTER TABLE ONLY "public"."group_members"
    ADD CONSTRAINT "group_members_pkey" PRIMARY KEY ("group_id", "user_id");



ALTER TABLE ONLY "public"."groups"
    ADD CONSTRAINT "groups_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."groups"
    ADD CONSTRAINT "groups_short_id_key" UNIQUE ("short_id");



ALTER TABLE ONLY "public"."heads_up_votes"
    ADD CONSTRAINT "heads_up_votes_pkey" PRIMARY KEY ("heads_up_id", "user_id");



ALTER TABLE ONLY "public"."heads_ups"
    ADD CONSTRAINT "heads_ups_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."join_requests"
    ADD CONSTRAINT "join_requests_pkey" PRIMARY KEY ("group_id", "user_id");



ALTER TABLE ONLY "public"."messages"
    ADD CONSTRAINT "messages_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."notifications"
    ADD CONSTRAINT "notifications_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profile_media"
    ADD CONSTRAINT "profile_media_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profile_spot_groups"
    ADD CONSTRAINT "profile_spot_groups_pkey" PRIMARY KEY ("user_id", "group_id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."push_subscriptions"
    ADD CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("endpoint");



ALTER TABLE ONLY "public"."rep_events"
    ADD CONSTRAINT "rep_events_pkey" PRIMARY KEY ("user_id", "road_id", "kind");



ALTER TABLE ONLY "public"."road_checks"
    ADD CONSTRAINT "road_checks_pkey" PRIMARY KEY ("road_id", "kind");



ALTER TABLE ONLY "public"."road_photos"
    ADD CONSTRAINT "road_photos_path_key" UNIQUE ("path");



ALTER TABLE ONLY "public"."road_photos"
    ADD CONSTRAINT "road_photos_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."road_ratings"
    ADD CONSTRAINT "road_ratings_pkey" PRIMARY KEY ("road_id", "user_id");



ALTER TABLE ONLY "public"."road_scores"
    ADD CONSTRAINT "road_scores_pkey" PRIMARY KEY ("spot_id");



ALTER TABLE ONLY "public"."speed_reports"
    ADD CONSTRAINT "speed_reports_pkey" PRIMARY KEY ("road_id", "user_id");



ALTER TABLE ONLY "public"."spot_groups"
    ADD CONSTRAINT "spot_groups_pkey" PRIMARY KEY ("spot_id", "group_id");



ALTER TABLE ONLY "public"."spots"
    ADD CONSTRAINT "spots_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."sunday_line_going"
    ADD CONSTRAINT "sunday_line_going_pkey" PRIMARY KEY ("sunday", "area", "user_id");



ALTER TABLE ONLY "public"."sunday_line_reminders"
    ADD CONSTRAINT "sunday_line_reminders_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."truth_ratings"
    ADD CONSTRAINT "truth_ratings_pkey" PRIMARY KEY ("road_id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "username_unique" UNIQUE ("username");



ALTER TABLE ONLY "public"."vehicle_photos"
    ADD CONSTRAINT "vehicle_photos_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."vehicles"
    ADD CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id");



CREATE INDEX "notify_log_actor" ON "private"."notify_log" USING "btree" ("actor_id", "kind");



CREATE INDEX "blocks_blocked" ON "public"."blocks" USING "btree" ("blocked_id");



CREATE INDEX "conversation_members_user" ON "public"."conversation_members" USING "btree" ("user_id");



CREATE INDEX "conversations_started_by" ON "public"."conversations" USING "btree" ("started_by", "created_at") WHERE ("started_by" IS NOT NULL);



CREATE INDEX "events_due" ON "public"."events" USING "btree" ("starts_at") WHERE ("status" = 'scheduled'::"public"."event_status");



CREATE INDEX "events_group" ON "public"."events" USING "btree" ("group_id", "starts_at");



CREATE INDEX "follows_followee" ON "public"."follows" USING "btree" ("followee_id", "status");



CREATE INDEX "group_invites_group" ON "public"."group_invites" USING "btree" ("group_id");



CREATE INDEX "group_members_user" ON "public"."group_members" USING "btree" ("user_id");



CREATE INDEX "heads_ups_by" ON "public"."heads_ups" USING "btree" ("created_by", "created_at");



CREATE INDEX "heads_ups_live" ON "public"."heads_ups" USING "btree" ("expires_at");



CREATE INDEX "messages_conversation" ON "public"."messages" USING "btree" ("conversation_id", "created_at" DESC);



CREATE INDEX "messages_sender_recent" ON "public"."messages" USING "btree" ("sender_id", "created_at" DESC) WHERE ("sender_id" IS NOT NULL);



CREATE INDEX "notifications_mine" ON "public"."notifications" USING "btree" ("user_id", "created_at" DESC);



CREATE UNIQUE INDEX "notifications_one_unread_activity" ON "public"."notifications" USING "btree" ("user_id", (("detail" ->> 'what'::"text"))) WHERE (("kind" = 'admin_activity'::"text") AND ("read_at" IS NULL));



CREATE UNIQUE INDEX "notifications_one_unread_chat" ON "public"."notifications" USING "btree" ("user_id", "conversation_id") WHERE (("kind" = 'message'::"text") AND ("read_at" IS NULL));



CREATE UNIQUE INDEX "one_organizer_per_group" ON "public"."group_members" USING "btree" ("group_id") WHERE ("role" = 'organizer'::"public"."group_role");



CREATE INDEX "profile_media_user" ON "public"."profile_media" USING "btree" ("user_id", "sort", "created_at");



CREATE INDEX "push_subscriptions_user" ON "public"."push_subscriptions" USING "btree" ("user_id");



CREATE INDEX "rep_events_day" ON "public"."rep_events" USING "btree" ("user_id", "decided_at");



CREATE INDEX "road_photos_road" ON "public"."road_photos" USING "btree" ("road_id", "created_at" DESC);



CREATE INDEX "road_photos_user" ON "public"."road_photos" USING "btree" ("user_id", "created_at");



CREATE INDEX "road_ratings_user" ON "public"."road_ratings" USING "btree" ("user_id");



CREATE INDEX "road_scores_queue" ON "public"."road_scores" USING "btree" ("status", "requested_at") WHERE ("status" = ANY (ARRAY['queued'::"public"."score_status", 'scoring'::"public"."score_status"]));



CREATE INDEX "spot_groups_group" ON "public"."spot_groups" USING "btree" ("group_id", "status");



CREATE INDEX "spots_owner" ON "public"."spots" USING "btree" ("owner_id", "created_at" DESC);



CREATE INDEX "spots_public" ON "public"."spots" USING "btree" ("public_status") WHERE ("public_status" = ANY (ARRAY['approved'::"public"."spot_public_status", 'pending'::"public"."spot_public_status"]));



CREATE INDEX "sunday_line_going_user" ON "public"."sunday_line_going" USING "btree" ("user_id");



CREATE INDEX "vehicle_photos_vehicle" ON "public"."vehicle_photos" USING "btree" ("vehicle_id", "sort", "created_at");



CREATE INDEX "vehicles_user" ON "public"."vehicles" USING "btree" ("user_id", "sort");



CREATE OR REPLACE TRIGGER "blocks_after_insert" AFTER INSERT ON "public"."blocks" FOR EACH ROW EXECUTE FUNCTION "private"."block_after_insert"();



CREATE OR REPLACE TRIGGER "conversation_read_clears" AFTER INSERT OR UPDATE OF "last_read_at" ON "public"."conversation_members" FOR EACH ROW EXECUTE FUNCTION "private"."chat_read_clears"();



CREATE OR REPLACE TRIGGER "event_rsvps_touch" BEFORE UPDATE ON "public"."event_rsvps" FOR EACH ROW EXECUTE FUNCTION "public"."touch_updated_at"();



CREATE OR REPLACE TRIGGER "events_admin_activity" AFTER INSERT ON "public"."events" FOR EACH ROW EXECUTE FUNCTION "private"."tell_admin_activity"('event');



CREATE OR REPLACE TRIGGER "events_after_write" AFTER INSERT OR UPDATE ON "public"."events" FOR EACH ROW EXECUTE FUNCTION "private"."event_after_write"();



CREATE OR REPLACE TRIGGER "events_before_write" BEFORE INSERT OR UPDATE ON "public"."events" FOR EACH ROW EXECUTE FUNCTION "private"."event_before_write"();



CREATE OR REPLACE TRIGGER "events_notify" AFTER INSERT OR UPDATE ON "public"."events" FOR EACH ROW EXECUTE FUNCTION "private"."events_notify"();



CREATE OR REPLACE TRIGGER "events_touch" BEFORE UPDATE ON "public"."events" FOR EACH ROW EXECUTE FUNCTION "public"."touch_updated_at"();



CREATE OR REPLACE TRIGGER "follows_before_insert" BEFORE INSERT ON "public"."follows" FOR EACH ROW EXECUTE FUNCTION "private"."follow_before_insert"();



CREATE OR REPLACE TRIGGER "follows_notify" AFTER INSERT OR DELETE OR UPDATE OF "status" ON "public"."follows" FOR EACH ROW EXECUTE FUNCTION "private"."follows_notify"();



CREATE OR REPLACE TRIGGER "follows_release_held" AFTER INSERT OR UPDATE OF "status" ON "public"."follows" FOR EACH ROW EXECUTE FUNCTION "private"."follows_release_held"();



CREATE OR REPLACE TRIGGER "group_members_clear_invite" AFTER INSERT ON "public"."group_members" FOR EACH ROW EXECUTE FUNCTION "private"."member_clears_invite"();



CREATE OR REPLACE TRIGGER "group_members_joined" AFTER INSERT ON "public"."group_members" FOR EACH ROW EXECUTE FUNCTION "private"."member_joined"();



CREATE OR REPLACE TRIGGER "group_members_left" AFTER DELETE ON "public"."group_members" FOR EACH ROW EXECUTE FUNCTION "private"."member_left"();



CREATE OR REPLACE TRIGGER "group_members_sees_from" BEFORE INSERT OR UPDATE ON "public"."group_members" FOR EACH ROW EXECUTE FUNCTION "private"."member_sees_from"();



CREATE OR REPLACE TRIGGER "groups_admin_activity" AFTER INSERT ON "public"."groups" FOR EACH ROW EXECUTE FUNCTION "private"."tell_admin_activity"('group');



CREATE OR REPLACE TRIGGER "groups_color_pick" BEFORE INSERT ON "public"."groups" FOR EACH ROW EXECUTE FUNCTION "private"."group_color_pick"();



CREATE OR REPLACE TRIGGER "groups_create_chat" AFTER INSERT ON "public"."groups" FOR EACH ROW EXECUTE FUNCTION "private"."group_after_insert"();



CREATE OR REPLACE TRIGGER "groups_mark_public" BEFORE INSERT OR UPDATE ON "public"."groups" FOR EACH ROW EXECUTE FUNCTION "private"."group_mark_public"();



CREATE OR REPLACE TRIGGER "groups_touch" BEFORE UPDATE ON "public"."groups" FOR EACH ROW EXECUTE FUNCTION "public"."touch_updated_at"();



CREATE OR REPLACE TRIGGER "groups_went_public" AFTER UPDATE OF "visibility" ON "public"."groups" FOR EACH ROW WHEN ((("old"."visibility" = 'private'::"public"."group_visibility") AND ("new"."visibility" = 'public'::"public"."group_visibility"))) EXECUTE FUNCTION "private"."group_went_public"();



CREATE OR REPLACE TRIGGER "heads_ups_alert_saved_roads" AFTER INSERT ON "public"."heads_ups" FOR EACH ROW EXECUTE FUNCTION "private"."heads_up_alerts"();



CREATE OR REPLACE TRIGGER "join_requests_gone" AFTER DELETE ON "public"."join_requests" FOR EACH ROW EXECUTE FUNCTION "private"."join_request_gone"();



CREATE OR REPLACE TRIGGER "join_requests_notify" AFTER INSERT ON "public"."join_requests" FOR EACH ROW EXECUTE FUNCTION "private"."join_request_notify"();



CREATE OR REPLACE TRIGGER "messages_after_insert" AFTER INSERT ON "public"."messages" FOR EACH ROW EXECUTE FUNCTION "private"."message_after_insert"();



CREATE OR REPLACE TRIGGER "messages_before_update" BEFORE UPDATE OF "body" ON "public"."messages" FOR EACH ROW EXECUTE FUNCTION "private"."message_before_update"();



CREATE OR REPLACE TRIGGER "messages_limits" BEFORE INSERT ON "public"."messages" FOR EACH ROW EXECUTE FUNCTION "private"."message_limits"();



CREATE OR REPLACE TRIGGER "messages_notify" AFTER INSERT ON "public"."messages" FOR EACH ROW EXECUTE FUNCTION "private"."messages_notify"();



CREATE OR REPLACE TRIGGER "messages_request_follow" AFTER INSERT ON "public"."messages" FOR EACH ROW EXECUTE FUNCTION "private"."message_request_follow"();



CREATE OR REPLACE TRIGGER "notifications_push" AFTER INSERT ON "public"."notifications" FOR EACH ROW EXECUTE FUNCTION "private"."push_notification"();



CREATE OR REPLACE TRIGGER "profile_media_limit" BEFORE INSERT ON "public"."profile_media" FOR EACH ROW EXECUTE FUNCTION "private"."enforce_row_limit"('24');



CREATE OR REPLACE TRIGGER "profiles_admin_activity" AFTER INSERT ON "public"."profiles" FOR EACH ROW EXECUTE FUNCTION "private"."tell_admin_activity"('member');



CREATE OR REPLACE TRIGGER "profiles_after_update" AFTER UPDATE OF "is_private" ON "public"."profiles" FOR EACH ROW EXECUTE FUNCTION "private"."profile_after_update"();



CREATE OR REPLACE TRIGGER "profiles_release_held" AFTER UPDATE OF "is_private" ON "public"."profiles" FOR EACH ROW EXECUTE FUNCTION "private"."profile_release_held"();



CREATE OR REPLACE TRIGGER "profiles_touch" BEFORE UPDATE ON "public"."profiles" FOR EACH ROW EXECUTE FUNCTION "public"."touch_updated_at"();



CREATE OR REPLACE TRIGGER "road_checks_notify" AFTER INSERT OR UPDATE OF "status" ON "public"."road_checks" FOR EACH ROW EXECUTE FUNCTION "private"."road_checks_notify"();



CREATE OR REPLACE TRIGGER "road_photos_limits" BEFORE INSERT ON "public"."road_photos" FOR EACH ROW EXECUTE FUNCTION "private"."road_photo_limits"();



CREATE OR REPLACE TRIGGER "road_ratings_admin_activity" AFTER INSERT ON "public"."road_ratings" FOR EACH ROW EXECUTE FUNCTION "private"."tell_admin_activity"('rating');



CREATE OR REPLACE TRIGGER "road_ratings_check_flags" AFTER INSERT OR UPDATE OF "flags", "pavement" ON "public"."road_ratings" FOR EACH ROW EXECUTE FUNCTION "private"."check_road_flags"();



CREATE OR REPLACE TRIGGER "road_ratings_time_flags" BEFORE INSERT OR UPDATE ON "public"."road_ratings" FOR EACH ROW EXECUTE FUNCTION "private"."time_flags"();



CREATE OR REPLACE TRIGGER "road_ratings_touch" BEFORE UPDATE ON "public"."road_ratings" FOR EACH ROW EXECUTE FUNCTION "public"."touch_updated_at"();



CREATE OR REPLACE TRIGGER "road_scores_notify" AFTER UPDATE OF "status" ON "public"."road_scores" FOR EACH ROW EXECUTE FUNCTION "private"."road_scores_notify"();



CREATE OR REPLACE TRIGGER "road_scores_start" AFTER INSERT OR UPDATE OF "status" ON "public"."road_scores" FOR EACH ROW WHEN (("new"."status" = 'queued'::"public"."score_status")) EXECUTE FUNCTION "private"."start_scoring"();



CREATE OR REPLACE TRIGGER "spot_groups_notify" AFTER INSERT OR UPDATE OF "status" ON "public"."spot_groups" FOR EACH ROW EXECUTE FUNCTION "private"."spot_groups_notify"();



CREATE OR REPLACE TRIGGER "spots_admin_activity" AFTER INSERT ON "public"."spots" FOR EACH ROW EXECUTE FUNCTION "private"."tell_admin_activity"('spot');



CREATE OR REPLACE TRIGGER "spots_before_insert" BEFORE INSERT ON "public"."spots" FOR EACH ROW EXECUTE FUNCTION "private"."spot_before_insert"();



CREATE OR REPLACE TRIGGER "spots_before_update" BEFORE UPDATE ON "public"."spots" FOR EACH ROW EXECUTE FUNCTION "private"."spot_before_update"();



CREATE OR REPLACE TRIGGER "spots_deleted" AFTER DELETE ON "public"."spots" FOR EACH ROW WHEN (("old"."kind" = 'road'::"public"."spot_kind")) EXECUTE FUNCTION "private"."spot_deleted"();



CREATE OR REPLACE TRIGGER "spots_line_changed" AFTER UPDATE OF "line" ON "public"."spots" FOR EACH ROW EXECUTE FUNCTION "private"."spot_line_changed"();



CREATE OR REPLACE TRIGGER "spots_line_readable" BEFORE INSERT OR UPDATE OF "line" ON "public"."spots" FOR EACH ROW EXECUTE FUNCTION "private"."spot_line_check"();



CREATE OR REPLACE TRIGGER "spots_notify" AFTER UPDATE ON "public"."spots" FOR EACH ROW WHEN ((("old"."public_status" IS DISTINCT FROM "new"."public_status") OR ("old"."reviewed_at" IS DISTINCT FROM "new"."reviewed_at"))) EXECUTE FUNCTION "private"."spots_notify"();



CREATE OR REPLACE TRIGGER "spots_place_off_public" BEFORE UPDATE OF "kind", "public_status" ON "public"."spots" FOR EACH ROW EXECUTE FUNCTION "private"."spot_place_off_public"();



CREATE OR REPLACE TRIGGER "spots_profile_pick" BEFORE UPDATE OF "show_on_profile" ON "public"."spots" FOR EACH ROW EXECUTE FUNCTION "private"."spot_profile_pick"();



CREATE OR REPLACE TRIGGER "spots_touch" BEFORE UPDATE ON "public"."spots" FOR EACH ROW EXECUTE FUNCTION "public"."touch_updated_at"();



CREATE OR REPLACE TRIGGER "sunday_line_going_limit" BEFORE INSERT ON "public"."sunday_line_going" FOR EACH ROW EXECUTE FUNCTION "private"."sunday_area_limit"();



CREATE OR REPLACE TRIGGER "vehicle_photos_limit" BEFORE INSERT ON "public"."vehicle_photos" FOR EACH ROW EXECUTE FUNCTION "private"."vehicle_photo_limit"();



CREATE OR REPLACE TRIGGER "vehicles_admin_activity" AFTER INSERT ON "public"."vehicles" FOR EACH ROW EXECUTE FUNCTION "private"."tell_admin_activity"('vehicle');



CREATE OR REPLACE TRIGGER "vehicles_limit" BEFORE INSERT ON "public"."vehicles" FOR EACH ROW EXECUTE FUNCTION "private"."enforce_row_limit"('10');



ALTER TABLE ONLY "private"."feedback"
    ADD CONSTRAINT "feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "private"."group_removals"
    ADD CONSTRAINT "group_removals_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "private"."group_removals"
    ADD CONSTRAINT "group_removals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "private"."invite_tokens"
    ADD CONSTRAINT "invite_tokens_invite_id_fkey" FOREIGN KEY ("invite_id") REFERENCES "public"."group_invites"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "private"."notify_log"
    ADD CONSTRAINT "notify_log_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "private"."notify_log"
    ADD CONSTRAINT "notify_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "private"."road_check_flaggers"
    ADD CONSTRAINT "road_check_flaggers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "private"."site_admins"
    ADD CONSTRAINT "site_admins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."blocks"
    ADD CONSTRAINT "blocks_blocked_id_fkey" FOREIGN KEY ("blocked_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."blocks"
    ADD CONSTRAINT "blocks_blocker_id_fkey" FOREIGN KEY ("blocker_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."conversation_members"
    ADD CONSTRAINT "conversation_members_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."conversation_members"
    ADD CONSTRAINT "conversation_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."conversations"
    ADD CONSTRAINT "conversations_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."conversations"
    ADD CONSTRAINT "conversations_started_by_fkey" FOREIGN KEY ("started_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."event_locations"
    ADD CONSTRAINT "event_locations_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."event_locations"
    ADD CONSTRAINT "event_locations_spot_id_fkey" FOREIGN KEY ("spot_id") REFERENCES "public"."spots"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."event_roads"
    ADD CONSTRAINT "event_roads_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."event_rsvps"
    ADD CONSTRAINT "event_rsvps_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."event_rsvps"
    ADD CONSTRAINT "event_rsvps_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."event_stops"
    ADD CONSTRAINT "event_stops_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."event_stops"
    ADD CONSTRAINT "event_stops_spot_id_fkey" FOREIGN KEY ("spot_id") REFERENCES "public"."spots"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."follows"
    ADD CONSTRAINT "follows_followee_id_fkey" FOREIGN KEY ("followee_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."follows"
    ADD CONSTRAINT "follows_follower_id_fkey" FOREIGN KEY ("follower_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."group_invites"
    ADD CONSTRAINT "group_invites_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."group_invites"
    ADD CONSTRAINT "group_invites_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."group_member_invites"
    ADD CONSTRAINT "group_member_invites_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."group_member_invites"
    ADD CONSTRAINT "group_member_invites_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."group_member_invites"
    ADD CONSTRAINT "group_member_invites_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."group_members"
    ADD CONSTRAINT "group_members_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."group_members"
    ADD CONSTRAINT "group_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."groups"
    ADD CONSTRAINT "groups_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."heads_up_votes"
    ADD CONSTRAINT "heads_up_votes_heads_up_id_fkey" FOREIGN KEY ("heads_up_id") REFERENCES "public"."heads_ups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."heads_up_votes"
    ADD CONSTRAINT "heads_up_votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."heads_ups"
    ADD CONSTRAINT "heads_ups_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."join_requests"
    ADD CONSTRAINT "join_requests_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."join_requests"
    ADD CONSTRAINT "join_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."messages"
    ADD CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."messages"
    ADD CONSTRAINT "messages_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."messages"
    ADD CONSTRAINT "messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."notifications"
    ADD CONSTRAINT "notifications_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."notifications"
    ADD CONSTRAINT "notifications_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."notifications"
    ADD CONSTRAINT "notifications_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."notifications"
    ADD CONSTRAINT "notifications_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."notifications"
    ADD CONSTRAINT "notifications_spot_id_fkey" FOREIGN KEY ("spot_id") REFERENCES "public"."spots"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."notifications"
    ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profile_media"
    ADD CONSTRAINT "profile_media_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profile_spot_groups"
    ADD CONSTRAINT "profile_spot_groups_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profile_spot_groups"
    ADD CONSTRAINT "profile_spot_groups_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."push_subscriptions"
    ADD CONSTRAINT "push_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."rep_events"
    ADD CONSTRAINT "rep_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."road_photos"
    ADD CONSTRAINT "road_photos_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."road_ratings"
    ADD CONSTRAINT "road_ratings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."road_scores"
    ADD CONSTRAINT "road_scores_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."road_scores"
    ADD CONSTRAINT "road_scores_spot_id_fkey" FOREIGN KEY ("spot_id") REFERENCES "public"."spots"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."speed_reports"
    ADD CONSTRAINT "speed_reports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."spot_groups"
    ADD CONSTRAINT "spot_groups_added_by_fkey" FOREIGN KEY ("added_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."spot_groups"
    ADD CONSTRAINT "spot_groups_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."spot_groups"
    ADD CONSTRAINT "spot_groups_spot_id_fkey" FOREIGN KEY ("spot_id") REFERENCES "public"."spots"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."spots"
    ADD CONSTRAINT "spots_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."sunday_line_going"
    ADD CONSTRAINT "sunday_line_going_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."sunday_line_reminders"
    ADD CONSTRAINT "sunday_line_reminders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."vehicle_photos"
    ADD CONSTRAINT "vehicle_photos_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."vehicle_photos"
    ADD CONSTRAINT "vehicle_photos_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."vehicles"
    ADD CONSTRAINT "vehicles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE "private"."feedback" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "private"."group_removals" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "private"."invite_tokens" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "private"."notify_log" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "private"."traffic_alerts" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "Accepted checks are public; the admin sees all" ON "public"."road_checks" FOR SELECT TO "authenticated", "anon" USING ((("status" = 'accepted'::"text") OR ( SELECT "private"."is_site_admin"() AS "is_site_admin")));



CREATE POLICY "Add photos to your own vehicles" ON "public"."vehicle_photos" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."vehicles" "v"
  WHERE (("v"."id" = "vehicle_photos"."vehicle_id") AND ("v"."user_id" = ( SELECT "auth"."uid"() AS "uid")))))));



CREATE POLICY "Add your own photos" ON "public"."profile_media" FOR INSERT TO "authenticated" WITH CHECK (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Add your own road photos" ON "public"."road_photos" FOR INSERT TO "authenticated" WITH CHECK (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Add your own spots" ON "public"."spots" FOR INSERT TO "authenticated" WITH CHECK (("owner_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Add your own vehicles" ON "public"."vehicles" FOR INSERT TO "authenticated" WITH CHECK (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Anyone sees a public group's shared spots" ON "public"."spot_groups" FOR SELECT TO "authenticated", "anon" USING ((("status" = 'accepted'::"public"."spot_group_status") AND "private"."shared_publicly"("spot_id", "group_id")));



CREATE POLICY "Approve requests to follow you" ON "public"."follows" FOR UPDATE TO "authenticated" USING (("followee_id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK ((("followee_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("status" = 'accepted'::"public"."follow_status")));



CREATE POLICY "Ask to join a public group" ON "public"."join_requests" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND (NOT "private"."is_member"("group_id")) AND (EXISTS ( SELECT 1
   FROM "public"."groups" "g"
  WHERE (("g"."id" = "join_requests"."group_id") AND ("g"."visibility" = 'public'::"public"."group_visibility") AND ("g"."join_policy" = 'request'::"public"."group_join_policy"))))));



CREATE POLICY "Block as yourself" ON "public"."blocks" FOR INSERT TO "authenticated" WITH CHECK (("blocker_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Change your RSVP" ON "public"."event_rsvps" FOR UPDATE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Change your own photos" ON "public"."profile_media" FOR UPDATE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Change your own rating" ON "public"."road_ratings" FOR UPDATE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Change your own report" ON "public"."speed_reports" FOR UPDATE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Change your own vehicles" ON "public"."vehicles" FOR UPDATE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Clear your own notifications" ON "public"."notifications" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Create your own profile" ON "public"."profiles" FOR INSERT TO "authenticated" WITH CHECK (("id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Delete your own messages" ON "public"."messages" FOR DELETE TO "authenticated" USING (("sender_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Delete your own profile" ON "public"."profiles" FOR DELETE TO "authenticated" USING (("id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Delete your own rating" ON "public"."road_ratings" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Delete your own report" ON "public"."speed_reports" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Delete your own spots" ON "public"."spots" FOR DELETE TO "authenticated" USING (("owner_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Edit your own messages" ON "public"."messages" FOR UPDATE TO "authenticated" USING (("sender_id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK ((("sender_id" = ( SELECT "auth"."uid"() AS "uid")) AND (NOT "private"."blocked_in"("conversation_id"))));



CREATE POLICY "Edit your own profile" ON "public"."profiles" FOR UPDATE TO "authenticated" USING (("id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Edit your own spots" ON "public"."spots" FOR UPDATE TO "authenticated" USING (("owner_id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("owner_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Event managers change events" ON "public"."events" FOR UPDATE TO "authenticated" USING ("private"."has_perm"("group_id", 'events'::"text")) WITH CHECK ("private"."has_perm"("group_id", 'events'::"text"));



CREATE POLICY "Event managers create events" ON "public"."events" FOR INSERT TO "authenticated" WITH CHECK (("private"."has_perm"("group_id", 'events'::"text") AND ("created_by" = ( SELECT "auth"."uid"() AS "uid"))));



CREATE POLICY "Event managers delete events" ON "public"."events" FOR DELETE TO "authenticated" USING ("private"."has_perm"("group_id", 'events'::"text"));



CREATE POLICY "Follow as yourself" ON "public"."follows" FOR INSERT TO "authenticated" WITH CHECK (("follower_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Invite managers see the group's links" ON "public"."group_invites" FOR SELECT TO "authenticated" USING ("private"."has_perm"("group_id", 'invites'::"text"));



CREATE POLICY "Invitees and inviters see invites" ON "public"."group_member_invites" FOR SELECT TO "authenticated" USING ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) OR "private"."has_perm"("group_id", 'invites'::"text")));



CREATE POLICY "Leave a group (organizers hand it off first)" ON "public"."group_members" FOR DELETE TO "authenticated" USING ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("role" <> 'organizer'::"public"."group_role")));



CREATE POLICY "Members see RSVPs" ON "public"."event_rsvps" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."events" "e"
  WHERE ("e"."id" = "event_rsvps"."event_id"))));



CREATE POLICY "Members see the location once it's released" ON "public"."event_locations" FOR SELECT TO "authenticated" USING ("private"."event_location_visible"("event_id"));



CREATE POLICY "Members see the route once the location is out" ON "public"."event_roads" FOR SELECT TO "authenticated" USING ("private"."event_location_visible"("event_id"));



CREATE POLICY "Members see the stops once the location is out" ON "public"."event_stops" FOR SELECT TO "authenticated" USING ("private"."event_location_visible"("event_id"));



CREATE POLICY "Members see their group's events" ON "public"."events" FOR SELECT TO "authenticated" USING (("private"."is_member"("group_id") AND "private"."sees_group_past"("group_id", "starts_at")));



CREATE POLICY "Members see their group's spot links" ON "public"."spot_groups" FOR SELECT TO "authenticated" USING ((("private"."is_member"("group_id") AND (("status" = 'accepted'::"public"."spot_group_status") OR ("added_by" = ( SELECT "auth"."uid"() AS "uid")) OR "private"."has_perm"("group_id", 'spots'::"text"))) OR (EXISTS ( SELECT 1
   FROM "public"."spots" "s"
  WHERE (("s"."id" = "spot_groups"."spot_id") AND ("s"."owner_id" = ( SELECT "auth"."uid"() AS "uid")))))));



CREATE POLICY "Members see who's in their group" ON "public"."group_members" FOR SELECT TO "authenticated" USING ("private"."is_member"("group_id"));



CREATE POLICY "Only the site admin" ON "public"."truth_ratings" TO "authenticated" USING (( SELECT "private"."is_site_admin"() AS "is_site_admin")) WITH CHECK (( SELECT "private"."is_site_admin"() AS "is_site_admin"));



CREATE POLICY "Organizer deletes the group" ON "public"."groups" FOR DELETE TO "authenticated" USING (("private"."group_role"("id") = 'organizer'::"public"."group_role"));



CREATE POLICY "Organizer edits the group" ON "public"."groups" FOR UPDATE TO "authenticated" USING (("private"."group_role"("id") = 'organizer'::"public"."group_role")) WITH CHECK (("private"."group_role"("id") = 'organizer'::"public"."group_role"));



CREATE POLICY "Pick public groups for your profile" ON "public"."profile_spot_groups" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."groups" "g"
  WHERE (("g"."id" = "profile_spot_groups"."group_id") AND ("g"."visibility" = 'public'::"public"."group_visibility"))))));



CREATE POLICY "Profiles are public" ON "public"."profiles" FOR SELECT TO "authenticated", "anon" USING (true);



CREATE POLICY "Public groups are visible; private ones to members" ON "public"."groups" FOR SELECT TO "authenticated", "anon" USING ((("visibility" = 'public'::"public"."group_visibility") OR "private"."is_member"("id")));



CREATE POLICY "RSVP as yourself" ON "public"."event_rsvps" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND "private"."is_member"("private"."event_group"("event_id"))));



CREATE POLICY "Rate as yourself" ON "public"."road_ratings" FOR INSERT TO "authenticated" WITH CHECK (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Read messages in your conversations" ON "public"."messages" FOR SELECT TO "authenticated" USING (("private"."in_conversation"("conversation_id") AND "private"."message_visible"("conversation_id", "created_at")));



CREATE POLICY "Remove your RSVP" ON "public"."event_rsvps" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Remove your own photos" ON "public"."profile_media" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Remove your own road photos" ON "public"."road_photos" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Remove your own vehicle photos" ON "public"."vehicle_photos" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Remove your own vehicles" ON "public"."vehicles" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Reorder your own vehicle photos" ON "public"."vehicle_photos" FOR UPDATE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Report as yourself" ON "public"."speed_reports" FOR INSERT TO "authenticated" WITH CHECK (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Reviews with their author, where you may see the author" ON "public"."road_ratings" FOR SELECT TO "authenticated", "anon" USING (("private"."can_see_details"("user_id") OR ( SELECT "private"."is_site_admin"() AS "is_site_admin")));



CREATE POLICY "Say you're in" ON "public"."sunday_line_going" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) AND (("sunday" >= (CURRENT_DATE - 1)) AND ("sunday" <= (CURRENT_DATE + 8)))));



CREATE POLICY "See follows" ON "public"."follows" FOR SELECT TO "authenticated", "anon" USING ((("follower_id" = ( SELECT "auth"."uid"() AS "uid")) OR ("followee_id" = ( SELECT "auth"."uid"() AS "uid")) OR (("status" = 'accepted'::"public"."follow_status") AND (NOT (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ANY (ARRAY["follows"."follower_id", "follows"."followee_id"])) AND "p"."is_private")))) AND (NOT "private"."blocked_between"(( SELECT "auth"."uid"() AS "uid"), "follower_id")) AND (NOT "private"."blocked_between"(( SELECT "auth"."uid"() AS "uid"), "followee_id")))));



CREATE POLICY "See photos you're allowed to" ON "public"."profile_media" FOR SELECT TO "authenticated", "anon" USING ("private"."can_see_details"("user_id"));



CREATE POLICY "See scores of spots you can see" ON "public"."road_scores" FOR SELECT TO "authenticated", "anon" USING ((EXISTS ( SELECT 1
   FROM "public"."spots" "s"
  WHERE ("s"."id" = "road_scores"."spot_id"))));



CREATE POLICY "See spots you're allowed to" ON "public"."spots" FOR SELECT TO "authenticated", "anon" USING ((("owner_id" = ( SELECT "auth"."uid"() AS "uid")) OR ("public_status" = 'approved'::"public"."spot_public_status") OR "private"."spot_in_member_group"("id") OR ("private"."can_see_details"("owner_id") AND "private"."profile_shows_spot"("owner_id", "id", "show_on_profile")) OR (("public_status" = 'pending'::"public"."spot_public_status") AND "private"."is_site_admin"())));



CREATE POLICY "See vehicle photos you're allowed to" ON "public"."vehicle_photos" FOR SELECT TO "authenticated", "anon" USING ("private"."can_see_details"("user_id"));



CREATE POLICY "See vehicles you're allowed to" ON "public"."vehicles" FOR SELECT TO "authenticated", "anon" USING ("private"."can_see_details"("user_id"));



CREATE POLICY "See who is in your conversations" ON "public"."conversation_members" FOR SELECT TO "authenticated" USING ("private"."in_conversation"("conversation_id"));



CREATE POLICY "See your conversations" ON "public"."conversations" FOR SELECT TO "authenticated" USING ("private"."in_conversation"("id"));



CREATE POLICY "See your own" ON "public"."sunday_line_going" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See your own blocks" ON "public"."blocks" FOR SELECT TO "authenticated" USING (("blocker_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See your own devices" ON "public"."push_subscriptions" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See your own notifications" ON "public"."notifications" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See your own profile spot groups" ON "public"."profile_spot_groups" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See your own reminder" ON "public"."sunday_line_reminders" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See your own rep" ON "public"."rep_events" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "See your own requests; approvers see the group's" ON "public"."join_requests" FOR SELECT TO "authenticated" USING ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) OR "private"."has_perm"("group_id", 'approve'::"text")));



CREATE POLICY "See your own road photos" ON "public"."road_photos" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Send as yourself where you're allowed" ON "public"."messages" FOR INSERT TO "authenticated" WITH CHECK ((("sender_id" = ( SELECT "auth"."uid"() AS "uid")) AND "private"."can_send"("conversation_id")));



CREATE POLICY "Speed reports with their author, where you may see the author" ON "public"."speed_reports" FOR SELECT TO "authenticated", "anon" USING (("private"."can_see_details"("user_id") OR ( SELECT "private"."is_site_admin"() AS "is_site_admin")));



CREATE POLICY "Take it back" ON "public"."sunday_line_going" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Turn your reminder off" ON "public"."sunday_line_reminders" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Turn your reminder on" ON "public"."sunday_line_reminders" FOR INSERT TO "authenticated" WITH CHECK (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Unblock as yourself" ON "public"."blocks" FOR DELETE TO "authenticated" USING (("blocker_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Unfollow or remove a follower" ON "public"."follows" FOR DELETE TO "authenticated" USING ((("follower_id" = ( SELECT "auth"."uid"() AS "uid")) OR ("followee_id" = ( SELECT "auth"."uid"() AS "uid"))));



CREATE POLICY "Unpick groups" ON "public"."profile_spot_groups" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "Withdraw your request" ON "public"."join_requests" FOR DELETE TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



ALTER TABLE "public"."blocks" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."conversation_members" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."conversations" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."event_locations" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."event_roads" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."event_rsvps" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."event_stops" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."events" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."follows" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."group_invites" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."group_member_invites" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."group_members" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."groups" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."heads_up_votes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."heads_ups" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."join_requests" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."messages" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."notifications" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."profile_media" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."profile_spot_groups" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."profiles" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."push_subscriptions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."rep_events" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."road_checks" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."road_photos" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."road_ratings" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."road_scores" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."speed_reports" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."spot_groups" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."spots" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."sunday_line_going" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."sunday_line_reminders" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."truth_ratings" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."vehicle_photos" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."vehicles" ENABLE ROW LEVEL SECURITY;


GRANT USAGE ON SCHEMA "private" TO "anon";
GRANT USAGE ON SCHEMA "private" TO "authenticated";



GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "private"."accepts_messages_from"("recipient" "uuid", "sender" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."accepts_messages_from"("recipient" "uuid", "sender" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."added_road_key"("p_spot" "uuid") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."blocked_between"("a" "uuid", "b" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."blocked_between"("a" "uuid", "b" "uuid") TO "anon";
GRANT ALL ON FUNCTION "private"."blocked_between"("a" "uuid", "b" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."blocked_in"("c" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."blocked_in"("c" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."can_see_details"("owner" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."can_see_details"("owner" "uuid") TO "anon";
GRANT ALL ON FUNCTION "private"."can_see_details"("owner" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."can_see_group"("g" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."can_see_group"("g" "uuid") TO "anon";
GRANT ALL ON FUNCTION "private"."can_see_group"("g" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."can_see_path"("path" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."can_see_path"("path" "text") TO "anon";
GRANT ALL ON FUNCTION "private"."can_see_path"("path" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."can_send"("c" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."can_send"("c" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."can_send_path"("path" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."can_send_path"("path" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."chat_photo_room"() FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."chat_photo_room"() TO "authenticated";



REVOKE ALL ON FUNCTION "private"."chat_read_clears"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."check_flaggers"("p_road" "text", "p_kind" "text") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."check_road_flags"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."credit_added_road"("p_spot" "uuid") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."decode_line"("p_line" "text") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."direct_key"("a" "uuid", "b" "uuid") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."dm_held"("recipient" "uuid", "sender" "uuid") FROM PUBLIC;



GRANT SELECT,DELETE ON TABLE "public"."events" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."events" TO "service_role";



GRANT INSERT("id") ON TABLE "public"."events" TO "authenticated";



GRANT INSERT("group_id") ON TABLE "public"."events" TO "authenticated";



GRANT INSERT("created_by") ON TABLE "public"."events" TO "authenticated";



GRANT INSERT("title"),UPDATE("title") ON TABLE "public"."events" TO "authenticated";



GRANT INSERT("description"),UPDATE("description") ON TABLE "public"."events" TO "authenticated";



GRANT INSERT("starts_at"),UPDATE("starts_at") ON TABLE "public"."events" TO "authenticated";



GRANT INSERT("ends_at"),UPDATE("ends_at") ON TABLE "public"."events" TO "authenticated";



GRANT INSERT("timezone"),UPDATE("timezone") ON TABLE "public"."events" TO "authenticated";



GRANT UPDATE("status") ON TABLE "public"."events" TO "authenticated";



GRANT INSERT("location_release_minutes"),UPDATE("location_release_minutes") ON TABLE "public"."events" TO "authenticated";



GRANT INSERT("announce_on_create"),UPDATE("announce_on_create") ON TABLE "public"."events" TO "authenticated";



GRANT INSERT("remind_before_minutes"),UPDATE("remind_before_minutes") ON TABLE "public"."events" TO "authenticated";



GRANT INSERT("remind_day_of"),UPDATE("remind_day_of") ON TABLE "public"."events" TO "authenticated";



GRANT ALL ON FUNCTION "private"."event_day_of_at"("ev" "public"."events") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."event_group"("e" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."event_group"("e" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."event_location_visible"("e" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."event_location_visible"("e" "uuid") TO "authenticated";



GRANT ALL ON FUNCTION "private"."event_when"("ev" "public"."events") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."events_notify"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."flag_count"("p_road" "text", "p_kind" "text", "p_since" timestamp with time zone) FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."follows_notify"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."follows_release_held"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."group_color_pick"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."group_file_count"("path" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."group_file_count"("path" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."group_mark_public"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."group_role"("g" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."group_role"("g" "uuid") TO "anon";
GRANT ALL ON FUNCTION "private"."group_role"("g" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."group_went_public"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."hand_on_group"("p_group" "uuid") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."has_perm"("g" "uuid", "perm" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."has_perm"("g" "uuid", "perm" "text") TO "anon";
GRANT ALL ON FUNCTION "private"."has_perm"("g" "uuid", "perm" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."heads_up_alerts"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."in_conversation"("c" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."in_conversation"("c" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."in_conversation_path"("path" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."in_conversation_path"("path" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."in_us"("lat" double precision, "lng" double precision) FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."is_added_drivers_road"("p_spot" "uuid") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."is_added_road"("p_spot" "uuid") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."is_member"("g" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."is_member"("g" "uuid") TO "anon";
GRANT ALL ON FUNCTION "private"."is_member"("g" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."is_site_admin"() FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."is_site_admin"() TO "anon";
GRANT ALL ON FUNCTION "private"."is_site_admin"() TO "authenticated";



REVOKE ALL ON FUNCTION "private"."join_request_gone"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."join_request_notify"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."line_ok"("p_line" "text") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."manages_spot"("sid" "uuid") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."member_clears_invite"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."member_joined"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."member_left"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."member_sees_from"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."members_with"("g" "uuid", "perm" "text") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."mentioned_usernames"("body" "text") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."message_limits"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."message_media_visible"("path" "text", "at" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."message_media_visible"("path" "text", "at" timestamp with time zone) TO "authenticated";



REVOKE ALL ON FUNCTION "private"."message_request_follow"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."message_visible"("p_conversation" "uuid", "p_at" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."message_visible"("p_conversation" "uuid", "p_at" timestamp with time zone) TO "authenticated";



REVOKE ALL ON FUNCTION "private"."messages_notify"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."meters_to_line"("p_line" "text", "p_lng" double precision, "p_lat" double precision) FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."my_file_count"("bucket" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."my_file_count"("bucket" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."my_road_photo_files"() FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."my_road_photo_files"() TO "authenticated";



REVOKE ALL ON FUNCTION "private"."near_line"("p_line" "text", "p_lng" double precision, "p_lat" double precision, "p_meters" double precision) FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."no_password"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."notify"("p_user" "uuid", "p_kind" "text", "p_actor" "uuid", "p_group" "uuid", "p_event" "uuid", "p_spot" "uuid", "p_road" "text", "p_title" "text", "p_detail" "jsonb") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."path_group"("path" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."path_group"("path" "text") TO "anon";
GRANT ALL ON FUNCTION "private"."path_group"("path" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."post_event_message"("ev" "public"."events", "body" "text") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."profile_release_held"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."profile_shows_spot"("owner" "uuid", "sid" "uuid", "picked" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."profile_shows_spot"("owner" "uuid", "sid" "uuid", "picked" boolean) TO "anon";
GRANT ALL ON FUNCTION "private"."profile_shows_spot"("owner" "uuid", "sid" "uuid", "picked" boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "private"."push_notification"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."random_token"("nbytes" integer) FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."refuse_removed"("p_group" "uuid", "p_user" "uuid") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."release_held"("recipient" "uuid", "sender" "uuid") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."rep_today"("p_user" "uuid") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."road_checks_notify"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."road_photo_limits"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."road_scores_notify"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."run_event_jobs"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."sees_group_past"("p_group" "uuid", "p_at" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."sees_group_past"("p_group" "uuid", "p_at" timestamp with time zone) TO "authenticated";



REVOKE ALL ON FUNCTION "private"."send_sunday_line_reminders"("p_now" timestamp with time zone) FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."shared_publicly"("sid" "uuid", "gid" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."shared_publicly"("sid" "uuid", "gid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "private"."shared_publicly"("sid" "uuid", "gid" "uuid") TO "authenticated";



GRANT SELECT ON TABLE "public"."spots" TO "anon";
GRANT SELECT,DELETE ON TABLE "public"."spots" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."spots" TO "service_role";



GRANT INSERT("owner_id") ON TABLE "public"."spots" TO "authenticated";



GRANT INSERT("kind"),UPDATE("kind") ON TABLE "public"."spots" TO "authenticated";



GRANT INSERT("name"),UPDATE("name") ON TABLE "public"."spots" TO "authenticated";



GRANT INSERT("description"),UPDATE("description") ON TABLE "public"."spots" TO "authenticated";



GRANT INSERT("category"),UPDATE("category") ON TABLE "public"."spots" TO "authenticated";



GRANT INSERT("lat"),UPDATE("lat") ON TABLE "public"."spots" TO "authenticated";



GRANT INSERT("lng"),UPDATE("lng") ON TABLE "public"."spots" TO "authenticated";



GRANT INSERT("road_id"),UPDATE("road_id") ON TABLE "public"."spots" TO "authenticated";



GRANT INSERT("road_region"),UPDATE("road_region") ON TABLE "public"."spots" TO "authenticated";



GRANT INSERT("start_frac"),UPDATE("start_frac") ON TABLE "public"."spots" TO "authenticated";



GRANT INSERT("end_frac"),UPDATE("end_frac") ON TABLE "public"."spots" TO "authenticated";



GRANT INSERT("line"),UPDATE("line") ON TABLE "public"."spots" TO "authenticated";



GRANT INSERT("show_on_profile"),UPDATE("show_on_profile") ON TABLE "public"."spots" TO "authenticated";



REVOKE ALL ON FUNCTION "private"."spot_checks"("s" "public"."spots") FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."spot_deleted"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."spot_groups_notify"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."spot_in_member_group"("sid" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."spot_in_member_group"("sid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "private"."spot_in_member_group"("sid" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."spot_in_private_group"("sid" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."spot_in_private_group"("sid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "private"."spot_in_private_group"("sid" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."spot_line_check"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."spot_place_off_public"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."spots_notify"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."start_scoring"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."sunday_area_limit"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."sweep_heads_ups"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."sweep_notifications"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."sweep_view_counts"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."tell_admin_activity"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."tell_admin_traffic"("p_now" timestamp with time zone) FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."time_flags"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."accept_group_spot"("p_spot" "uuid", "p_group" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."accept_group_spot"("p_spot" "uuid", "p_group" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."add_heads_up"("p_kind" "text", "p_lng" double precision, "p_lat" double precision, "p_note" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."add_heads_up"("p_kind" "text", "p_lng" double precision, "p_lat" double precision, "p_note" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."add_spot_to_group"("p_spot" "uuid", "p_group" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."add_spot_to_group"("p_spot" "uuid", "p_group" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_feedback"("p_open" boolean, "p_limit" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_feedback"("p_open" boolean, "p_limit" integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_feedback_done"("p_id" "uuid", "p_done" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_feedback_done"("p_id" "uuid", "p_done" boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_recent_heads_ups"("p_limit" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_recent_heads_ups"("p_limit" integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_stats"("p_days" integer, "p_from" "date", "p_to" "date", "p_group" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_stats"("p_days" integer, "p_from" "date", "p_to" "date", "p_group" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_visit_sources"("p_from" "date", "p_to" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_visit_sources"("p_from" "date", "p_to" "date") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."am_site_admin"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."am_site_admin"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."answer_group_invite"("p_group" "uuid", "p_accept" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."answer_group_invite"("p_group" "uuid", "p_accept" boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."chat_people"("p_conversation" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."chat_people"("p_conversation" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."claim_push"("p_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."claim_push"("p_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."claim_score_jobs"("p_limit" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."claim_score_jobs"("p_limit" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."count_view"("p_page" "text", "p_road" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."count_view"("p_page" "text", "p_road" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."count_view"("p_page" "text", "p_road" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."count_visit"("p_pages" "text"[], "p_road" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."count_visit"("p_pages" "text"[], "p_road" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."count_visit"("p_pages" "text"[], "p_road" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."create_group"("p_name" "text", "p_description" "text", "p_home_area" "text", "p_visibility" "public"."group_visibility", "p_join_policy" "public"."group_join_policy") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_group"("p_name" "text", "p_description" "text", "p_home_area" "text", "p_visibility" "public"."group_visibility", "p_join_policy" "public"."group_join_policy") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."create_invite"("p_group" "uuid", "p_label" "text", "p_expires_at" timestamp with time zone, "p_max_uses" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_invite"("p_group" "uuid", "p_label" "text", "p_expires_at" timestamp with time zone, "p_max_uses" integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."decide_join_request"("p_group" "uuid", "p_user" "uuid", "p_approve" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."decide_join_request"("p_group" "uuid", "p_user" "uuid", "p_approve" boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."delete_my_account"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."delete_my_account"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."drop_push_device"("p_endpoint" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."drop_push_device"("p_endpoint" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."fail_score_job"("p_spot" "uuid", "p_note" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."fail_score_job"("p_spot" "uuid", "p_note" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."finish_score_job"("p_spot" "uuid", "p_scores" "jsonb", "p_details" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."finish_score_job"("p_spot" "uuid", "p_scores" "jsonb", "p_details" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."follow_counts"("person" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."follow_counts"("person" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."follow_counts"("person" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."group_member_count"("p_group" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."group_member_count"("p_group" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."group_member_count"("p_group" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."group_visitor_summary"("p_group" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."group_visitor_summary"("p_group" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."group_visitor_summary"("p_group" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."invite_preview"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."invite_preview"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."invite_preview"("p_token" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."invite_to_group"("p_group" "uuid", "p_username" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."invite_to_group"("p_group" "uuid", "p_username" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."join_group"("p_group" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."join_group"("p_group" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."live_heads_ups"("w" double precision, "s" double precision, "e" double precision, "n" double precision) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."live_heads_ups"("w" double precision, "s" double precision, "e" double precision, "n" double precision) TO "anon";
GRANT ALL ON FUNCTION "public"."live_heads_ups"("w" double precision, "s" double precision, "e" double precision, "n" double precision) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."mark_notifications_read"("p_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."mark_notifications_read"("p_ids" "uuid"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."mark_read"("p_conversation" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."mark_read"("p_conversation" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."message_candidates"("q" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."message_candidates"("q" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."my_conversations"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."my_conversations"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."my_solo_groups"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."my_solo_groups"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."profile_spot_public_groups"("p_user" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."profile_spot_public_groups"("p_user" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."profile_spot_public_groups"("p_user" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."profile_spots"("p_user" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."profile_spots"("p_user" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."profile_spots"("p_user" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."redeem_invite"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."redeem_invite"("p_token" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."remove_member"("p_group" "uuid", "p_user" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."remove_member"("p_group" "uuid", "p_user" "uuid") TO "authenticated";



GRANT SELECT,DELETE ON TABLE "public"."messages" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."messages" TO "service_role";



GRANT INSERT("conversation_id") ON TABLE "public"."messages" TO "authenticated";



GRANT INSERT("sender_id") ON TABLE "public"."messages" TO "authenticated";



GRANT INSERT("body"),UPDATE("body") ON TABLE "public"."messages" TO "authenticated";



GRANT INSERT("media_path") ON TABLE "public"."messages" TO "authenticated";



GRANT INSERT("media_kind") ON TABLE "public"."messages" TO "authenticated";



REVOKE ALL ON FUNCTION "public"."remove_message"("p_message" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."remove_message"("p_message" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."remove_push_subscription"("p_endpoint" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."remove_push_subscription"("p_endpoint" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."remove_spot_from_group"("p_spot" "uuid", "p_group" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."remove_spot_from_group"("p_spot" "uuid", "p_group" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."rep_summary"("p_user" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."rep_summary"("p_user" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."rep_summary"("p_user" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."request_road_score"("p_spot" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."request_road_score"("p_spot" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."review_road_check"("p_road" "text", "p_kind" "text", "p_accept" boolean, "p_points" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."review_road_check"("p_road" "text", "p_kind" "text", "p_accept" boolean, "p_points" integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."review_spot"("p_spot" "uuid", "p_approve" boolean, "p_note" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."review_spot"("p_spot" "uuid", "p_approve" boolean, "p_note" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."revoke_invite"("p_invite" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."revoke_invite"("p_invite" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."road_photos"("p_road" "text", "p_limit" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."road_photos"("p_road" "text", "p_limit" integer) TO "anon";
GRANT ALL ON FUNCTION "public"."road_photos"("p_road" "text", "p_limit" integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."road_reviews"("p_road" "text", "p_limit" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."road_reviews"("p_road" "text", "p_limit" integer) TO "anon";
GRANT ALL ON FUNCTION "public"."road_reviews"("p_road" "text", "p_limit" integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."roads_driven"("p_user" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."roads_driven"("p_user" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."roads_driven"("p_user" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."save_push_subscription"("p_endpoint" "text", "p_p256dh" "text", "p_auth" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_push_subscription"("p_endpoint" "text", "p_p256dh" "text", "p_auth" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."search_people"("q" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."search_people"("q" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."send_feedback"("p_kind" "text", "p_body" "text", "p_page" "text", "p_road" "text", "p_device" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."send_feedback"("p_kind" "text", "p_body" "text", "p_page" "text", "p_road" "text", "p_device" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."send_feedback"("p_kind" "text", "p_body" "text", "p_page" "text", "p_road" "text", "p_device" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."set_event_location"("p_event" "uuid", "p_spot" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."set_event_location"("p_event" "uuid", "p_spot" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."set_event_route"("p_event" "uuid", "p_roads" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."set_event_route"("p_event" "uuid", "p_roads" "jsonb") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."set_event_stops"("p_event" "uuid", "p_stops" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."set_event_stops"("p_event" "uuid", "p_stops" "jsonb") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."set_member_role"("p_group" "uuid", "p_user" "uuid", "p_role" "public"."group_role", "p_permissions" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."set_member_role"("p_group" "uuid", "p_user" "uuid", "p_role" "public"."group_role", "p_permissions" "text"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."start_direct"("p_user" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."start_direct"("p_user" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."submit_spot_public"("p_spot" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."submit_spot_public"("p_spot" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."suggest_people"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."suggest_people"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."sunday_line_people"("p_sunday" "date", "p_area" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."sunday_line_people"("p_sunday" "date", "p_area" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."sunday_line_people"("p_sunday" "date", "p_area" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."transfer_organizer"("p_group" "uuid", "p_user" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."transfer_organizer"("p_group" "uuid", "p_user" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."trusted_checkers"("p_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."trusted_checkers"("p_ids" "uuid"[]) TO "anon";
GRANT ALL ON FUNCTION "public"."trusted_checkers"("p_ids" "uuid"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."unread_count"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."unread_count"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."unread_notifications"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."unread_notifications"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."vote_heads_up"("p_id" "uuid", "p_still_there" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."vote_heads_up"("p_id" "uuid", "p_still_there" boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."withdraw_spot_public"("p_spot" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."withdraw_spot_public"("p_spot" "uuid") TO "authenticated";



GRANT SELECT,DELETE ON TABLE "public"."blocks" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."blocks" TO "service_role";



GRANT INSERT("blocker_id") ON TABLE "public"."blocks" TO "authenticated";



GRANT INSERT("blocked_id") ON TABLE "public"."blocks" TO "authenticated";



GRANT SELECT ON TABLE "public"."conversation_members" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."conversation_members" TO "service_role";



GRANT SELECT ON TABLE "public"."conversations" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."conversations" TO "service_role";



GRANT SELECT ON TABLE "public"."event_locations" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."event_locations" TO "service_role";



GRANT SELECT ON TABLE "public"."event_roads" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."event_roads" TO "service_role";



GRANT SELECT,DELETE ON TABLE "public"."event_rsvps" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."event_rsvps" TO "service_role";



GRANT INSERT("event_id") ON TABLE "public"."event_rsvps" TO "authenticated";



GRANT INSERT("user_id") ON TABLE "public"."event_rsvps" TO "authenticated";



GRANT INSERT("status"),UPDATE("status") ON TABLE "public"."event_rsvps" TO "authenticated";



GRANT SELECT ON TABLE "public"."event_stops" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."event_stops" TO "service_role";



GRANT SELECT ON TABLE "public"."follows" TO "anon";
GRANT SELECT,DELETE ON TABLE "public"."follows" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."follows" TO "service_role";



GRANT INSERT("follower_id") ON TABLE "public"."follows" TO "authenticated";



GRANT INSERT("followee_id") ON TABLE "public"."follows" TO "authenticated";



GRANT UPDATE("status") ON TABLE "public"."follows" TO "authenticated";



GRANT SELECT ON TABLE "public"."group_invites" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."group_invites" TO "service_role";



GRANT SELECT ON TABLE "public"."group_member_invites" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."group_member_invites" TO "service_role";



GRANT SELECT,DELETE ON TABLE "public"."group_members" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."group_members" TO "service_role";



GRANT SELECT ON TABLE "public"."groups" TO "anon";
GRANT SELECT,DELETE ON TABLE "public"."groups" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."groups" TO "service_role";



GRANT UPDATE("name") ON TABLE "public"."groups" TO "authenticated";



GRANT UPDATE("description") ON TABLE "public"."groups" TO "authenticated";



GRANT UPDATE("home_area") ON TABLE "public"."groups" TO "authenticated";



GRANT UPDATE("visibility") ON TABLE "public"."groups" TO "authenticated";



GRANT UPDATE("join_policy") ON TABLE "public"."groups" TO "authenticated";



GRANT UPDATE("avatar_path") ON TABLE "public"."groups" TO "authenticated";



GRANT UPDATE("avatar_source_path") ON TABLE "public"."groups" TO "authenticated";



GRANT UPDATE("avatar_crop") ON TABLE "public"."groups" TO "authenticated";



GRANT UPDATE("banner_path") ON TABLE "public"."groups" TO "authenticated";



GRANT UPDATE("banner_source_path") ON TABLE "public"."groups" TO "authenticated";



GRANT UPDATE("banner_crop") ON TABLE "public"."groups" TO "authenticated";



GRANT UPDATE("color") ON TABLE "public"."groups" TO "authenticated";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."heads_up_votes" TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."heads_ups" TO "service_role";



GRANT SELECT,DELETE ON TABLE "public"."join_requests" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."join_requests" TO "service_role";



GRANT INSERT("group_id") ON TABLE "public"."join_requests" TO "authenticated";



GRANT INSERT("user_id") ON TABLE "public"."join_requests" TO "authenticated";



GRANT INSERT("message") ON TABLE "public"."join_requests" TO "authenticated";



GRANT SELECT,DELETE ON TABLE "public"."notifications" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."notifications" TO "service_role";



GRANT SELECT ON TABLE "public"."profile_media" TO "anon";
GRANT SELECT,DELETE ON TABLE "public"."profile_media" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."profile_media" TO "service_role";



GRANT INSERT("user_id") ON TABLE "public"."profile_media" TO "authenticated";



GRANT INSERT("path") ON TABLE "public"."profile_media" TO "authenticated";



GRANT INSERT("kind") ON TABLE "public"."profile_media" TO "authenticated";



GRANT INSERT("caption"),UPDATE("caption") ON TABLE "public"."profile_media" TO "authenticated";



GRANT INSERT("sort"),UPDATE("sort") ON TABLE "public"."profile_media" TO "authenticated";



GRANT SELECT,INSERT,DELETE ON TABLE "public"."profile_spot_groups" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."profile_spot_groups" TO "service_role";



GRANT DELETE ON TABLE "public"."profiles" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."profiles" TO "service_role";



GRANT SELECT("id") ON TABLE "public"."profiles" TO "anon";
GRANT SELECT("id"),INSERT("id") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("display_name") ON TABLE "public"."profiles" TO "anon";
GRANT SELECT("display_name"),INSERT("display_name"),UPDATE("display_name") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("created_at") ON TABLE "public"."profiles" TO "anon";
GRANT SELECT("created_at") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("username") ON TABLE "public"."profiles" TO "anon";
GRANT SELECT("username"),INSERT("username"),UPDATE("username") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("bio") ON TABLE "public"."profiles" TO "anon";
GRANT SELECT("bio"),INSERT("bio"),UPDATE("bio") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("avatar_path") ON TABLE "public"."profiles" TO "anon";
GRANT SELECT("avatar_path"),INSERT("avatar_path"),UPDATE("avatar_path") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("avatar_preset") ON TABLE "public"."profiles" TO "anon";
GRANT SELECT("avatar_preset"),INSERT("avatar_preset"),UPDATE("avatar_preset") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("banner_path") ON TABLE "public"."profiles" TO "anon";
GRANT SELECT("banner_path"),INSERT("banner_path"),UPDATE("banner_path") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("is_private") ON TABLE "public"."profiles" TO "anon";
GRANT SELECT("is_private"),INSERT("is_private"),UPDATE("is_private") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("avatar_source_path"),INSERT("avatar_source_path"),UPDATE("avatar_source_path") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("avatar_crop"),INSERT("avatar_crop"),UPDATE("avatar_crop") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("banner_source_path"),INSERT("banner_source_path"),UPDATE("banner_source_path") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("banner_crop"),INSERT("banner_crop"),UPDATE("banner_crop") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("dm_policy") ON TABLE "public"."profiles" TO "anon";
GRANT SELECT("dm_policy"),INSERT("dm_policy"),UPDATE("dm_policy") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT("spots_display") ON TABLE "public"."profiles" TO "anon";
GRANT SELECT("spots_display") ON TABLE "public"."profiles" TO "authenticated";



GRANT SELECT ON TABLE "public"."push_subscriptions" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."push_subscriptions" TO "service_role";



GRANT SELECT ON TABLE "public"."rep_events" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."rep_events" TO "service_role";



GRANT SELECT ON TABLE "public"."road_checks" TO "anon";
GRANT SELECT ON TABLE "public"."road_checks" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."road_checks" TO "service_role";



GRANT SELECT ON TABLE "public"."road_ratings" TO "anon";
GRANT SELECT,DELETE ON TABLE "public"."road_ratings" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."road_ratings" TO "service_role";



GRANT INSERT("road_id") ON TABLE "public"."road_ratings" TO "authenticated";



GRANT INSERT("user_id") ON TABLE "public"."road_ratings" TO "authenticated";



GRANT INSERT("pavement"),UPDATE("pavement") ON TABLE "public"."road_ratings" TO "authenticated";



GRANT INSERT("traffic"),UPDATE("traffic") ON TABLE "public"."road_ratings" TO "authenticated";



GRANT INSERT("vehicle"),UPDATE("vehicle") ON TABLE "public"."road_ratings" TO "authenticated";



GRANT INSERT("drove_it"),UPDATE("drove_it") ON TABLE "public"."road_ratings" TO "authenticated";



GRANT INSERT("note"),UPDATE("note") ON TABLE "public"."road_ratings" TO "authenticated";



GRANT INSERT("worth"),UPDATE("worth") ON TABLE "public"."road_ratings" TO "authenticated";



GRANT INSERT("local_best"),UPDATE("local_best") ON TABLE "public"."road_ratings" TO "authenticated";



GRANT INSERT("flags"),UPDATE("flags") ON TABLE "public"."road_ratings" TO "authenticated";



GRANT SELECT ON TABLE "public"."speed_reports" TO "anon";
GRANT SELECT,DELETE ON TABLE "public"."speed_reports" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."speed_reports" TO "service_role";



GRANT INSERT("road_id") ON TABLE "public"."speed_reports" TO "authenticated";



GRANT INSERT("user_id") ON TABLE "public"."speed_reports" TO "authenticated";



GRANT INSERT("posted_limit"),UPDATE("posted_limit") ON TABLE "public"."speed_reports" TO "authenticated";



GRANT UPDATE("reported_at") ON TABLE "public"."speed_reports" TO "authenticated";



GRANT SELECT ON TABLE "public"."road_community" TO "anon";
GRANT SELECT ON TABLE "public"."road_community" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."road_community" TO "service_role";



GRANT SELECT,DELETE ON TABLE "public"."road_photos" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."road_photos" TO "service_role";



GRANT INSERT("road_id") ON TABLE "public"."road_photos" TO "authenticated";



GRANT INSERT("path") ON TABLE "public"."road_photos" TO "authenticated";



GRANT INSERT("caption") ON TABLE "public"."road_photos" TO "authenticated";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."road_scores" TO "service_role";



GRANT SELECT("spot_id") ON TABLE "public"."road_scores" TO "anon";
GRANT SELECT("spot_id") ON TABLE "public"."road_scores" TO "authenticated";



GRANT SELECT("status") ON TABLE "public"."road_scores" TO "anon";
GRANT SELECT("status") ON TABLE "public"."road_scores" TO "authenticated";



GRANT SELECT("requested_at") ON TABLE "public"."road_scores" TO "anon";
GRANT SELECT("requested_at") ON TABLE "public"."road_scores" TO "authenticated";



GRANT SELECT("started_at") ON TABLE "public"."road_scores" TO "anon";
GRANT SELECT("started_at") ON TABLE "public"."road_scores" TO "authenticated";



GRANT SELECT("scored_at") ON TABLE "public"."road_scores" TO "anon";
GRANT SELECT("scored_at") ON TABLE "public"."road_scores" TO "authenticated";



GRANT SELECT("attempts") ON TABLE "public"."road_scores" TO "anon";
GRANT SELECT("attempts") ON TABLE "public"."road_scores" TO "authenticated";



GRANT SELECT("scores") ON TABLE "public"."road_scores" TO "anon";
GRANT SELECT("scores") ON TABLE "public"."road_scores" TO "authenticated";



GRANT SELECT("details") ON TABLE "public"."road_scores" TO "anon";
GRANT SELECT("details") ON TABLE "public"."road_scores" TO "authenticated";



GRANT SELECT("note") ON TABLE "public"."road_scores" TO "anon";
GRANT SELECT("note") ON TABLE "public"."road_scores" TO "authenticated";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."spot_groups" TO "service_role";



GRANT SELECT("spot_id") ON TABLE "public"."spot_groups" TO "anon";
GRANT SELECT("spot_id") ON TABLE "public"."spot_groups" TO "authenticated";



GRANT SELECT("group_id") ON TABLE "public"."spot_groups" TO "anon";
GRANT SELECT("group_id") ON TABLE "public"."spot_groups" TO "authenticated";



GRANT SELECT("status") ON TABLE "public"."spot_groups" TO "anon";
GRANT SELECT("status") ON TABLE "public"."spot_groups" TO "authenticated";



GRANT SELECT("created_at") ON TABLE "public"."spot_groups" TO "anon";
GRANT SELECT("created_at") ON TABLE "public"."spot_groups" TO "authenticated";



GRANT SELECT,DELETE ON TABLE "public"."sunday_line_going" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."sunday_line_going" TO "service_role";



GRANT INSERT("sunday") ON TABLE "public"."sunday_line_going" TO "authenticated";



GRANT INSERT("area") ON TABLE "public"."sunday_line_going" TO "authenticated";



GRANT INSERT("user_id") ON TABLE "public"."sunday_line_going" TO "authenticated";



GRANT SELECT,DELETE ON TABLE "public"."sunday_line_reminders" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."sunday_line_reminders" TO "service_role";



GRANT INSERT("user_id") ON TABLE "public"."sunday_line_reminders" TO "authenticated";



GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."truth_ratings" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."truth_ratings" TO "service_role";



GRANT SELECT ON TABLE "public"."vehicle_photos" TO "anon";
GRANT SELECT,DELETE ON TABLE "public"."vehicle_photos" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."vehicle_photos" TO "service_role";



GRANT INSERT("vehicle_id") ON TABLE "public"."vehicle_photos" TO "authenticated";



GRANT INSERT("user_id") ON TABLE "public"."vehicle_photos" TO "authenticated";



GRANT INSERT("path") ON TABLE "public"."vehicle_photos" TO "authenticated";



GRANT INSERT("sort"),UPDATE("sort") ON TABLE "public"."vehicle_photos" TO "authenticated";



GRANT SELECT ON TABLE "public"."vehicles" TO "anon";
GRANT SELECT,DELETE ON TABLE "public"."vehicles" TO "authenticated";
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."vehicles" TO "service_role";



GRANT INSERT("user_id") ON TABLE "public"."vehicles" TO "authenticated";



GRANT INSERT("kind"),UPDATE("kind") ON TABLE "public"."vehicles" TO "authenticated";



GRANT INSERT("year"),UPDATE("year") ON TABLE "public"."vehicles" TO "authenticated";



GRANT INSERT("make"),UPDATE("make") ON TABLE "public"."vehicles" TO "authenticated";



GRANT INSERT("model"),UPDATE("model") ON TABLE "public"."vehicles" TO "authenticated";



GRANT INSERT("sort"),UPDATE("sort") ON TABLE "public"."vehicles" TO "authenticated";



GRANT INSERT("note"),UPDATE("note") ON TABLE "public"."vehicles" TO "authenticated";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT UPDATE ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT UPDATE ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT UPDATE ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO "service_role";







