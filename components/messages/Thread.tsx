"use client";

import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { BackIcon, MoreIcon, PlusIcon, EditIcon, TrashIcon } from "@/components/ActionIcons";
import Avatar from "@/components/Avatar";
import GroupAvatar from "@/components/groups/GroupAvatar";
import { openPhoto } from "@/components/PhotoViewer";
import { useAuth } from "@/components/AuthProvider";
import { GALLERY, ImageError, prepareImage } from "@/lib/images";
import { chatBreak, chatDay, clockTime } from "@/lib/time";
import { useSwipeLeft } from "./useSwipeLeft";
import { matchPeople, mentionAt, MentionList, MentionText, type ChatPerson } from "./mentions";
import {
  getSupabase, PROFILE_COLUMNS, signedChatUrls,
  type ConversationSummary, type Message, type Profile,
  limitMessage,
} from "@/lib/supabase";
import { ask } from "@/lib/ask";

const PAGE = 50;

export default function Thread({ conversationId, embedded = false }: { conversationId: string; embedded?: boolean }) {
  const { user, profile } = useAuth();
  const [messages, setMessages] = useState<Message[] | null>(null);
  // Everyone else in the chat, for @ suggestions and mention links (11.62).
  const [chatPeople, setChatPeople] = useState<ChatPerson[]>([]);
  const me = profile?.username ?? null;
  const known = useMemo(() => new Set([...chatPeople.map((p) => p.username), ...(me ? [me] : [])]), [chatPeople, me]);
  const [people, setPeople] = useState<Record<string, Profile>>({});
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [info, setInfo] = useState<ConversationSummary | null>(null);
  const [blocked, setBlocked] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState<Set<string>>(new Set());
  const [more, setMore] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);
  const [missing, setMissing] = useState(false);
  // Couldn't reach the server (offline); a retry or coming back tries again (11.82).
  const [failed, setFailed] = useState(false);
  // Bumped when the app comes back to the screen: reconnects live updates.
  const [resumed, setResumed] = useState(0);
  const messagesRef = useRef<Message[] | null>(null);
  messagesRef.current = messages;
  // One message at a time shows its time (tapped) or its buttons (swiped left).
  const [tapped, setTapped] = useState<string | null>(null);
  const [swiped, setSwiped] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const peopleRef = useRef(people);
  peopleRef.current = people;

  const addPeople = useCallback(async (ids: string[]) => {
    const sb = getSupabase();
    const need = [...new Set(ids)].filter((id) => !peopleRef.current[id]);
    if (!sb || !need.length) return;
    const { data } = await sb.from("profiles").select(PROFILE_COLUMNS).in("id", need);
    setPeople((p) => ({ ...p, ...Object.fromEntries(((data as Profile[] | null) ?? []).map((x) => [x.id, x])) }));
  }, []);

  const addUrls = useCallback(async (msgs: Message[]) => {
    const paths = msgs.flatMap((m) => (m.media_path ? [m.media_path] : []));
    if (paths.length) {
      const u = await signedChatUrls(paths);
      setUrls((x) => ({ ...x, ...u }));
    }
  }, []);

  const markRead = useCallback(() => {
    getSupabase()?.rpc("mark_read", { p_conversation: conversationId }).then(() => {
      window.dispatchEvent(new Event("sl-unread"));
    });
  }, [conversationId]);

  // First load, again on coming back if it failed.
  const retryFirstLoad = failed && resumed;
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !user) return;
    let gone = false;
    (async () => {
      const [m, convs, b, cp] = await Promise.all([
        sb.from("messages").select("*").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(PAGE),
        sb.rpc("my_conversations"),
        sb.from("blocks").select("blocked_id").eq("blocker_id", user.id),
        sb.rpc("chat_people", { p_conversation: conversationId }),
      ]);
      if (gone) return;
      if (m.error || convs.error) {
        setFailed(true);
        return;
      }
      setFailed(false);
      const row = ((convs.data as ConversationSummary[] | null) ?? []).find((c) => c.id === conversationId) ?? null;
      if (!row) {
        setMissing(true);
        return;
      }
      const msgs = ((m.data as Message[] | null) ?? []).reverse();
      setMissing(false);
      setInfo(row);
      setChatPeople((cp.data as ChatPerson[] | null) ?? []);
      setMore(msgs.length === PAGE);
      setBlocked(new Set(((b.data as { blocked_id: string }[] | null) ?? []).map((x) => x.blocked_id)));
      await Promise.all([addPeople(msgs.flatMap((x) => (x.sender_id ? [x.sender_id] : []))), addUrls(msgs)]);
      setMessages(msgs);
      markRead();
    })();
    return () => {
      gone = true;
    };
  }, [conversationId, user, addPeople, addUrls, markRead, retryFirstLoad]);

  // Back from the background (11.82): phones pause the live connection, so
  // fetch what came in or changed meanwhile, then reconnect.
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !user) return;
    let busy = false;
    const catchUp = async () => {
      if (document.visibilityState !== "visible" || busy) return;
      busy = true;
      setResumed((n) => n + 1);
      const have = messagesRef.current;
      if (have) {
        const { data, error } = await sb.from("messages").select("*").eq("conversation_id", conversationId)
          .order("created_at", { ascending: false }).limit(PAGE);
        if (!error && data) {
          const latest = (data as Message[]).reverse();
          await Promise.all([addPeople(latest.flatMap((x) => (x.sender_id ? [x.sender_id] : []))), addUrls(latest)]);
          setMessages((list) => {
            if (!list) return list;
            const last = list[list.length - 1];
            // More came in than one page: start from the newest page.
            if (latest.length === PAGE && last && latest[0].created_at > last.created_at) {
              setMore(true);
              return latest;
            }
            const byId = new Map(latest.map((x) => [x.id, x]));
            const kept = list.map((x) => byId.get(x.id) ?? x);
            const seen = new Set(kept.map((x) => x.id));
            return [...kept, ...latest.filter((x) => !seen.has(x.id))];
          });
          if (latest.some((x) => x.sender_id !== user.id)) markRead();
        }
      }
      busy = false;
    };
    document.addEventListener("visibilitychange", catchUp);
    window.addEventListener("online", catchUp);
    return () => {
      document.removeEventListener("visibilitychange", catchUp);
      window.removeEventListener("online", catchUp);
    };
  }, [conversationId, user, addPeople, addUrls, markRead]);

  // Live: new and edited messages (the database only sends ones you may read).
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !user) return;
    const channel = sb
      .channel(`conversation-${conversationId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
        async (payload) => {
          const m = payload.new as Message;
          await Promise.all([addPeople(m.sender_id ? [m.sender_id] : []), addUrls([m])]);
          setMessages((list) => (list && !list.some((x) => x.id === m.id) ? [...list, m] : list));
          if (m.sender_id !== user.id) markRead();
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
        (payload) => {
          const m = payload.new as Message;
          setMessages((list) => list?.map((x) => (x.id === m.id ? m : x)) ?? list);
        },
      )
      .subscribe();
    return () => {
      sb.removeChannel(channel);
    };
  }, [conversationId, user, addPeople, addUrls, markRead, resumed]);

  // Stay at the bottom when new messages arrive, unless reading older ones.
  useLayoutEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, tapped]);

  async function loadOlder() {
    const sb = getSupabase();
    if (!sb || !messages?.length) return;
    const { data, error } = await sb.from("messages").select("*").eq("conversation_id", conversationId)
      .lt("created_at", messages[0].created_at).order("created_at", { ascending: false }).limit(PAGE);
    // A dropped connection keeps the button, so it can be tapped again.
    setOlderFailed(!!error);
    if (error) return;
    const older = ((data as Message[] | null) ?? []).reverse();
    await Promise.all([addPeople(older.flatMap((x) => (x.sender_id ? [x.sender_id] : []))), addUrls(older)]);
    stick.current = false;
    setMore(older.length === PAGE);
    setMessages((list) => [...older, ...(list ?? [])]);
  }

  if (failed && !messages) {
    return (
      <div className={embedded ? "" : "page narrow"} role="alert">
        <p>Couldn&apos;t load this chat. Check your connection.</p>
        <p><button type="button" className="chip" onClick={() => setResumed((n) => n + 1)}>Try again</button></p>
      </div>
    );
  }
  if (missing) {
    return (
      <div className={embedded ? "" : "page narrow"}>
        <p>This conversation isn&apos;t available. <Link href="/messages">Back to messages</Link></p>
      </div>
    );
  }
  if (!messages || !user) return <div className={embedded ? "" : "page narrow"}><p className="fine">Loading...</p></div>;

  const tap = (id: string) => setTapped((now) => (now === id ? null : id));

  const row = (m: Message, before: Message | undefined) => {
    if (!m.sender_id) {
      // A post from Sunday Line about an event.
      return (
        <div className="msg system">
          <p onClick={() => tap(m.id)}><b>Sunday Line</b> {m.body}</p>
          <span className="msg-meta">
            <MessageTime message={m} shown={tapped === m.id} />
            {m.event_id && <Link href={`/e/${m.event_id}`}>Open event</Link>}
          </span>
        </div>
      );
    }
    if (blocked.has(m.sender_id) && !shown.has(m.id)) {
      return (
        <p className="msg hidden-msg">
          Message from someone you blocked.{" "}
          <button type="button" className="link" onClick={() => setShown(new Set([...shown, m.id]))}>Show</button>
        </p>
      );
    }
    const mine = m.sender_id === user.id;
    return (
      <Bubble
        message={m}
        mine={mine}
        who={people[m.sender_id]}
        showName={info?.kind === "group" && !mine && before?.sender_id !== m.sender_id}
        known={known}
        me={me}
        url={m.media_path ? urls[m.media_path] : undefined}
        timeShown={tapped === m.id}
        onTap={() => tap(m.id)}
        open={swiped === m.id}
        onOpen={(open) => setSwiped((now) => (open ? m.id : now === m.id ? null : now))}
        onChanged={(next) => setMessages((list) => list?.map((x) => (x.id === next.id ? next : x)) ?? null)}
      />
    );
  };

  return (
    <div className={embedded ? "thread embedded" : "thread page narrow"}>
      {!embedded && info && <ThreadHeader info={info} />}
      <div
        ref={list}
        className="messages"
        role="log"
        aria-live="polite"
        aria-label="Messages"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        onPointerDown={(e) => {
          if (swiped && !(e.target as Element).closest(`[data-msg="${swiped}"]`)) setSwiped(null);
        }}
      >
        {more && <button type="button" className="link older" onClick={loadOlder}>{olderFailed ? "Couldn't load. Try again" : "Load earlier messages"}</button>}
        {messages.length === 0 && <p className="fine empty">No messages yet. Say hi.</p>}
        {messages.map((m, i) => (
          <Fragment key={m.id}>
            {chatBreak(messages[i - 1]?.created_at, m.created_at) && (
              <p className="msg-break"><time dateTime={m.created_at}><b>{chatDay(m.created_at)}</b> {clockTime(m.created_at)}</time></p>
            )}
            {row(m, messages[i - 1])}
          </Fragment>
        ))}
      </div>
      {info?.waiting && (
        <p className="panel-note waiting-note">
          @{info.other_username} has a private profile. They&apos;ll see your messages when they accept your follow request.
        </p>
      )}
      {info?.can_send ? (
        <Composer conversationId={conversationId} userId={user.id} people={chatPeople} onSent={(m) => {
          stick.current = true;
          addUrls([m]);
          setMessages((list) => (list && !list.some((x) => x.id === m.id) ? [...list, m] : list));
        }} />
      ) : (
        <p className="panel-note">
          {info?.kind === "direct" ? "You can't send messages to this person right now." : "You can't post here right now."}
        </p>
      )}
    </div>
  );
}

function ThreadHeader({ info }: { info: ConversationSummary }) {
  if (info.kind === "group") {
    return (
      <header className="thread-head">
        <Link href="/messages" className="round-act" aria-label="Back to messages"><BackIcon /></Link>
        <GroupAvatar shortId={info.group_short_id} name={info.group_name} size={36} />
        <Link href={`/g/${info.group_short_id}`}><b>{info.group_name}</b></Link>
      </header>
    );
  }
  return (
    <header className="thread-head">
      <Link href="/messages" className="round-act" aria-label="Back to messages"><BackIcon /></Link>
      <Avatar person={{ display_name: info.other_display_name ?? "?", avatar_path: info.other_avatar_path, avatar_preset: info.other_avatar_preset }} size={36} />
      <Link href={`/u/${info.other_username}`}>
        <b>{info.other_display_name}</b> <span className="fine">@{info.other_username}</span>
      </Link>
    </header>
  );
}

/** A message's time of day. Out of sight until the message is tapped, but always there for screen readers. */
function MessageTime({ message: m, shown }: { message: Message; shown: boolean }) {
  return (
    <time className={shown ? "" : "visually-hidden"} dateTime={m.created_at} title={new Date(m.created_at).toLocaleString()}>
      {clockTime(m.created_at)}
    </time>
  );
}

function Bubble({ message: m, mine, who, showName, known, me, url, timeShown, onTap, open, onOpen, onChanged }: {
  message: Message;
  mine: boolean;
  who: Profile | undefined;
  showName: boolean;
  known: Set<string>;
  me: string | null;
  url: string | undefined;
  timeShown: boolean;
  onTap: () => void;
  /** Slid left, showing Edit and Delete. */
  open: boolean;
  onOpen: (open: boolean) => void;
  onChanged: (m: Message) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [editFailed, setEditFailed] = useState(false);
  const [removeFailed, setRemoveFailed] = useState(false);
  const [text, setText] = useState(m.body ?? "");
  const removed = !!m.deleted_at;
  const canChange = mine && !removed && !editing;
  const line = useRef<HTMLDivElement>(null);
  const swipe = useSwipeLeft(line, open, onOpen, canChange);

  async function save() {
    const sb = getSupabase();
    if (!sb) return;
    const body = text.trim();
    if (!body && !m.media_path) return;
    if (body === (m.body ?? "")) return setEditing(false);
    const { data } = await sb.from("messages").update({ body: body || null }).eq("id", m.id).select("*").single();
    // On a failed save the editor stays open with the text, so nothing typed is lost.
    if (!data) return setEditFailed(true);
    onChanged(data as Message);
    setEditFailed(false);
    setEditing(false);
  }

  async function remove() {
    const sb = getSupabase();
    if (!sb || !(await ask("Delete this message for everyone?", "Delete", { danger: true }))) return;
    const { data, error } = await sb.rpc("remove_message", { p_message: m.id });
    setRemoveFailed(!!error);
    if (error || !data) return;
    if (m.media_path) await sb.storage.from("message-media").remove([m.media_path]);
    onOpen(false);
    onChanged(data as Message);
  }

  return (
    <div className={`msg${mine ? " mine" : ""}`} data-msg={m.id}>
      {showName && who && (
        <Link href={`/u/${who.username}`} className="msg-name">
          <Avatar person={who} size={20} /> {who.display_name}
        </Link>
      )}
      <div ref={line} className={`msg-line${canChange ? " swipes" : ""}${open && canChange ? " open" : ""}`} {...swipe}>
        <div className="msg-slide">
          {canChange && (
            <button type="button" className="msg-more" aria-label="Edit or delete" aria-expanded={open} onClick={() => onOpen(!open)}>
              <MoreIcon />
            </button>
          )}
          {removed ? (
            <div className="bubble removed" onClick={onTap}><p>Message removed</p></div>
          ) : (
            <div
              className="bubble"
              onClick={(e) => {
                if (editing || (e.target as Element).closest("a")) return;
                if (open) onOpen(false);
                else onTap();
              }}
            >
              {url && (
                <button type="button" className="photo-button" onClick={() => !open && openPhoto(url, m.media_kind === "gif" ? "GIF" : "Photo")}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={m.media_kind === "gif" ? "GIF" : "Photo"} loading="lazy" draggable={false} />
                </button>
              )}
              {editing ? (
                <div className="edit">
                  <textarea value={text} maxLength={2000} rows={2} autoFocus onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)} onChange={(e) => setText(e.target.value)} aria-label="Edit message" />
                  <div className="row">
                    <button type="button" className="button small" onClick={save}>Save</button>
                    <button type="button" className="button ghost small" onClick={() => { setEditing(false); setEditFailed(false); }}>Cancel</button>
                  </div>
                  {editFailed && <p className="hint warn" role="alert">Couldn&apos;t save. Try again.</p>}
                </div>
              ) : (
                m.body && <p><MentionText text={m.body} known={known} me={me} /></p>
              )}
            </div>
          )}
        </div>
        {canChange && (
          <div className="msg-acts" inert={!open}>
            <button type="button" aria-label="Edit" title="Edit" onClick={() => { setText(m.body ?? ""); setEditing(true); onOpen(false); }}><EditIcon /></button>
            <button type="button" className="danger" aria-label="Delete" title="Delete" onClick={remove}><TrashIcon /></button>
          </div>
        )}
      </div>
      <span className="msg-meta">
        <MessageTime message={m} shown={timeShown} />
        {m.edited_at && !removed && <span>Edited</span>}
      </span>
      {removeFailed && !removed && <p className="hint warn" role="alert">Couldn&apos;t delete. Try again.</p>}
    </div>
  );
}

function Composer({ conversationId, userId, people, onSent }: {
  conversationId: string;
  userId: string;
  people: ChatPerson[];
  onSent: (m: Message) => void;
}) {
  const [text, setText] = useState("");
  // The @word being typed and the highlighted suggestion.
  const [at, setAt] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const listId = useId();
  const matches = at ? matchPeople(people, at.query) : [];
  const listOpen = matches.length > 0;

  function track(el: HTMLTextAreaElement) {
    const next = el.selectionStart === el.selectionEnd ? mentionAt(el.value, el.selectionStart) : null;
    if (next?.start !== at?.start || next?.query !== at?.query) setActive(0);
    setAt(next);
  }

  function pick(p: ChatPerson) {
    const el = box.current;
    if (!el || !at) return;
    const caret = el.selectionStart;
    const insert = `@${p.username} `;
    const next = text.slice(0, at.start) + insert + text.slice(caret).replace(/^ /, "");
    setText(next);
    setAt(null);
    const pos = at.start + insert.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  }
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // A second Enter before the first send answers would send the same text again.
  const sending = useRef(false);

  async function send(media?: { path: string; kind: "image" | "gif" }) {
    const sb = getSupabase();
    const body = text.trim();
    if (!sb || (!body && !media) || sending.current) return;
    sending.current = true;
    setBusy(media ? "Sending photo..." : "Sending...");
    setError(null);
    const { data, error } = await sb
      .from("messages")
      .insert({ conversation_id: conversationId, body: body || null, media_path: media?.path ?? null, media_kind: media?.kind ?? null })
      .select("*")
      .single();
    sending.current = false;
    setBusy(null);
    if (error || !data) {
      if (media) await sb.storage.from("message-media").remove([media.path]);
      setError(limitMessage(error) ?? "Couldn't send. They may not be taking messages right now.");
      return;
    }
    // Anything typed while it was sending is the next message.
    setText((now) => (now.trim() === body ? "" : now.startsWith(text) ? now.slice(text.length).trimStart() : now));
    onSent(data as Message);
    box.current?.focus();
  }

  async function attach(file: File | undefined) {
    const sb = getSupabase();
    if (!sb || !file) return;
    setBusy("Preparing photo...");
    setError(null);
    try {
      const img = await prepareImage(file, GALLERY);
      const path = `${conversationId}/${userId}-${crypto.randomUUID()}.${img.ext}`;
      const up = await sb.storage.from("message-media").upload(path, img.blob, { contentType: img.contentType });
      if (up.error) throw new ImageError("Couldn't upload the photo.");
      await send({ path, kind: img.kind });
    } catch (e) {
      setBusy(null);
      setError(e instanceof ImageError ? e.message : "Couldn't send the photo.");
    }
  }

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <button type="button" className="round-act" aria-label="Add a photo or GIF" title="Add a photo or GIF" disabled={!!busy} onClick={() => input.current?.click()}><PlusIcon size={20} /></button>
      <textarea
        ref={box}
        rows={1}
        maxLength={2000}
        value={text}
        placeholder="Message"
        aria-label="Message"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={listOpen}
        aria-controls={listOpen ? listId : undefined}
        aria-activedescendant={listOpen ? `${listId}-${active}` : undefined}
        onChange={(e) => {
          setText(e.target.value);
          track(e.target);
        }}
        onSelect={(e) => track(e.currentTarget)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          if (listOpen) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => (i + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
              return;
            }
            if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              pick(matches[Math.min(active, matches.length - 1)]);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setAt(null);
              return;
            }
          }
          // Enter sends on a keyboard; Shift+Enter adds a line.
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(hover: hover)").matches) {
            e.preventDefault();
            send();
          }
        }}
      />
      <button type="submit" className="button small" disabled={!!busy || !text.trim()}>{busy ?? "Send"}</button>
      {listOpen && <MentionList id={listId} people={matches} active={Math.min(active, matches.length - 1)} onPick={pick} />}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ""; }} />
      {error && <p className="hint warn" role="alert">{error}</p>}
    </form>
  );
}
