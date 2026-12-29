"use client";

import { useCallback, useEffect, useState } from "react";
import Avatar from "@/components/Avatar";
import PersonRow from "@/components/profile/PersonRow";
import GroupPictures from "./GroupPictures";
import { dbSays } from "@/lib/dbErrors";
import { can, type Membership } from "@/lib/groups";
import { useAction } from "@/lib/useAction";
import {
  getSupabase, PROFILE_COLUMNS, type Group, type GroupVisibility, type JoinPolicy, type Profile,
} from "@/lib/supabase";
import { useOnReturn } from "@/lib/useOnReturn";
import { GROUP_COLORS, GROUP_COLOR_NAMES, ownerCss } from "@/lib/spots";
import { ask } from "@/lib/ask";

interface Request {
  user_id: string;
  message: string | null;
  created_at: string;
  person: Profile | null;
}

interface Invite {
  id: string;
  label: string | null;
  expires_at: string | null;
  max_uses: number | null;
  use_count: number;
  revoked_at: string | null;
  created_at: string;
}

export default function GroupManage({ group, me, urls, onChanged, onDeleted }: {
  group: Group;
  me: Membership;
  urls: Record<string, string>;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  return (
    <div className="manage">
      {me.role === "organizer" && (
        <section aria-labelledby="pictures">
          <h2 id="pictures">Group picture and banner</h2>
          <GroupPictures group={group} urls={urls} onChanged={onChanged} />
        </section>
      )}
      {can(me, "approve") && <Requests group={group} onChanged={onChanged} />}
      {can(me, "invites") && <InviteMember group={group} />}
      {can(me, "invites") && <Invites group={group} />}
      {me.role === "organizer" && <Settings group={group} onChanged={onChanged} onDeleted={onDeleted} />}
    </div>
  );
}

function Requests({ group, onChanged }: { group: Group; onChanged: () => void }) {
  const [rows, setRows] = useState<Request[] | null>(null);
  const { busy, error, run } = useAction();
  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    const { data, error } = await sb
      .from("join_requests")
      .select(`user_id, message, created_at, person:profiles!join_requests_user_id_fkey(${PROFILE_COLUMNS})`)
      .eq("group_id", group.id)
      .order("created_at");
    setRows((now) => (error ? now ?? [] : (data as unknown as Request[]) ?? []));
  }, [group.id]);
  useEffect(() => {
    load();
  }, [load]);
  useOnReturn(load);

  async function decide(r: Request, approve: boolean) {
    const sb = getSupabase();
    if (!sb) return;
    const ok = await run(() => sb.rpc("decide_join_request", { p_group: group.id, p_user: r.user_id, p_approve: approve }),
      approve ? "Couldn't approve. Try again." : "Couldn't decline. Try again.");
    await load();
    if (ok) onChanged();
  }

  return (
    <section aria-labelledby="requests">
      <h2 id="requests">Requests to join</h2>
      {group.visibility === "private" || group.join_policy === "open" ? (
        <p className="fine">{group.visibility === "private" ? "Private groups grow by invite link." : "Anyone can join right now, so there are no requests."}</p>
      ) : !rows ? <p className="fine">Loading...</p> : rows.length === 0 ? (
        <p className="fine">No one is waiting.</p>
      ) : (
        <ul className="people">
          {rows.map((r) => r.person && (
            <li key={r.user_id} className="member">
              <PersonRow as="div" person={r.person}>
                <button type="button" className="button small" disabled={busy} onClick={() => decide(r, true)}>Approve</button>
                <button type="button" className="button ghost small" disabled={busy} onClick={() => decide(r, false)}>Decline</button>
              </PersonRow>
              {r.message && <p className="request-note">&ldquo;{r.message}&rdquo;</p>}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="hint warn" role="alert">{error}</p>}
    </section>
  );
}

const EXPIRY: [string, number | null][] = [["Never", null], ["1 day", 1], ["7 days", 7], ["30 days", 30]];
const USES: [string, number | null][] = [["No limit", null], ["1 person", 1], ["10 people", 10], ["50 people", 50]];

interface Candidate {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  avatar_preset: string | null;
}

/** Invite a member by username (11.40); they get a notification to join or decline.
 *  Typing shows matching people with their picture, name and @username, so you
 *  invite the right person (11.73). Blocked people never show (search_people). */
/** invite_to_group's errors, by code (its messages are in the 20261130 migration). */
const INVITE_ERROR: Record<string, string> = {
  "42501": "You can't invite people to this group.",
  P0002: "No member with that username.",
  "23505": "They're already in the group.",
  "54000": "That's the limit for today.",
};

function InviteMember({ group }: { group: Group }) {
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [found, setFound] = useState<Candidate[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [picked, setPicked] = useState<Candidate | null>(null);
  const [members, setMembers] = useState<Set<string>>(new Set());
  const listId = `invite-people-${group.id}`;

  useEffect(() => {
    let live = true;
    getSupabase()?.from("group_members").select("user_id").eq("group_id", group.id)
      .then(({ data }) => { if (live && data) setMembers(new Set(data.map((r) => r.user_id as string))); });
    return () => { live = false; };
  }, [group.id]);

  const term = username.trim().replace(/^@/, "").toLowerCase();
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || term.length < 2 || (picked && picked.username === term)) {
      setFound([]);
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      const { data } = await sb.rpc("search_people", { q: term });
      if (!live) return;
      setFound(((data as Candidate[] | null) ?? []).slice(0, 8));
      setActive(-1);
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [term, picked]);

  function pick(p: Candidate) {
    setPicked(p);
    setUsername(`@${p.username}`);
    setOpen(false);
    setFound([]);
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || found.length === 0) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => (i + 1) % found.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => (i <= 0 ? found.length - 1 : i - 1)); }
    else if (e.key === "Enter" && active >= 0) { e.preventDefault(); pick(found[active]); }
    else if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const name = username.trim().replace(/^@/, "");
    if (!name) return;
    setBusy(true);
    setMsg(null);
    const { error } = (await getSupabase()?.rpc("invite_to_group", { p_group: group.id, p_username: name })) ?? {};
    setBusy(false);
    if (!error) {
      setMsg({ ok: true, text: `Invited @${name}. They'll see it in their notifications.` });
      setUsername("");
      setPicked(null);
    } else {
      setMsg({ ok: false, text: INVITE_ERROR[error.code] ?? "Couldn't send the invite. Try again." });
    }
  }

  const showList = open && found.length > 0;
  const chosen = picked && picked.username === term ? picked : null;
  return (
    <section aria-labelledby="invite-member">
      <h2 id="invite-member">Invite a member</h2>
      <form className="row invite-member" onSubmit={send}>
        <label className="grow invite-find">
          <span className="visually-hidden">Username</span>
          <input
            value={username}
            onChange={(e) => { setUsername(e.target.value); setOpen(true); setMsg(null); }}
            onKeyDown={onKey}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            placeholder="@username or name"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={41}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showList}
            aria-controls={listId}
            aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          />
          {showList && (
            <ul className="mention-list invite-list" id={listId} role="listbox" aria-label="People">
              {found.map((p, i) => {
                const inGroup = members.has(p.id);
                return (
                  <li
                    key={p.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    className={i === active ? "active" : undefined}
                    // Keep the focus in the box until the click lands.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(p)}
                  >
                    <Avatar person={p} size={32} />
                    <span><b>{p.display_name}</b> <span className="fine">@{p.username}{inGroup ? ", already in the group" : ""}</span></span>
                  </li>
                );
              })}
            </ul>
          )}
        </label>
        <button type="submit" className="button" disabled={busy || !username.trim()}>{busy ? "Inviting..." : "Invite"}</button>
      </form>
      {chosen && (
        <p className="invite-chosen">
          <Avatar person={chosen} size={28} />
          <span>Inviting <b>{chosen.display_name}</b> <span className="fine">@{chosen.username}</span></span>
        </p>
      )}
      {msg && <p className={msg.ok ? "fine" : "hint warn"} role="status">{msg.text}</p>}
    </section>
  );
}

function Invites({ group }: { group: Group }) {
  const [rows, setRows] = useState<Invite[] | null>(null);
  const [label, setLabel] = useState("");
  const [days, setDays] = useState<number | null>(7);
  const [uses, setUses] = useState<number | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    const { data, error } = await sb.from("group_invites").select("*").eq("group_id", group.id).order("created_at", { ascending: false });
    setRows((now) => (error ? now ?? [] : (data as Invite[] | null) ?? []));
  }, [group.id]);
  useEffect(() => {
    load();
  }, [load]);
  useOnReturn(load);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb) return;
    setError(null);
    const { data, error } = await sb.rpc("create_invite", {
      p_group: group.id,
      p_label: label,
      p_expires_at: days ? new Date(Date.now() + days * 86400000).toISOString() : null,
      p_max_uses: uses,
    });
    if (error || !data) {
      setError(dbSays(error, "inviteLinks") ? "Too many open links. Revoke some first." : "Couldn't make a link.");
      return;
    }
    setFresh(`${window.location.origin}/j/${data as string}`);
    setCopied(false);
    setLabel("");
    load();
  }

  async function revoke(i: Invite) {
    const sb = getSupabase();
    if (!sb) return;
    setError(null);
    const { error } = await sb.rpc("revoke_invite", { p_invite: i.id });
    if (error) setError("Couldn't revoke that link. Try again.");
    load();
  }

  const status = (i: Invite) =>
    i.revoked_at ? "Revoked"
      : i.expires_at && new Date(i.expires_at) < new Date() ? "Expired"
        : i.max_uses !== null && i.use_count >= i.max_uses ? "Used up"
          : null;

  return (
    <section aria-labelledby="invites">
      <h2 id="invites">Invite links</h2>
      <p className="fine">Anyone with a link can join, even a private group. Each link is shown once, so copy it when you make it.</p>
      <form onSubmit={create} className="form rate">
        <label>
          <span>Label (optional, only you see it)</span>
          <input maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Cars and coffee flyer" />
        </label>
        <fieldset>
          <legend>Stops working after</legend>
          <div className="seg">
            {EXPIRY.map(([t, v]) => <button key={t} type="button" aria-pressed={days === v} onClick={() => setDays(v)}>{t}</button>)}
          </div>
        </fieldset>
        <fieldset>
          <legend>How many people can use it</legend>
          <div className="seg">
            {USES.map(([t, v]) => <button key={t} type="button" aria-pressed={uses === v} onClick={() => setUses(v)}>{t}</button>)}
          </div>
        </fieldset>
        <button type="submit" className="button">Make a link</button>
        {error && <p className="hint warn" role="alert">{error}</p>}
      </form>
      {fresh && (
        <div className="fresh-link" role="status">
          <p><b>Your new link</b> (copy it now; it won&apos;t be shown again):</p>
          <input readOnly value={fresh} onFocus={(e) => e.target.select()} aria-label="New invite link" />
          <button
            type="button"
            className="button small"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(fresh);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
      )}
      {rows && rows.length > 0 && (
        <ul className="invites">
          {rows.map((i) => (
            <li key={i.id}>
              <span>
                <b>{i.label || "Invite link"}</b>
                <span className="fine">
                  {[
                    `${i.use_count} ${i.use_count === 1 ? "join" : "joins"}${i.max_uses ? ` of ${i.max_uses}` : ""}`,
                    i.expires_at ? `until ${new Date(i.expires_at).toLocaleDateString()}` : "no end date",
                    status(i),
                  ].filter(Boolean).join(" · ")}
                </span>
              </span>
              {!status(i) && <button type="button" className="link" onClick={() => revoke(i)}>Revoke</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Settings({ group, onChanged, onDeleted }: { group: Group; onChanged: () => void; onDeleted: () => void }) {
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? "");
  const [area, setArea] = useState(group.home_area ?? "");
  const [visibility, setVisibility] = useState<GroupVisibility>(group.visibility);
  const [join, setJoin] = useState<JoinPolicy>(group.join_policy);
  const [color, setColor] = useState<number>(group.color ?? 0);
  const [message, setMessage] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (group.visibility === "private" && visibility === "public" && !(await ask(
      `Make ${group.name} public? Anyone can find it, and everyone who joins can read the whole chat and see past meets and where they were. Spots other members shared come off the group; they can add them again.`,
      "Make it public",
    ))) return;
    const { error } = await getSupabase()!.from("groups").update({
      name: name.trim(),
      description: description.trim() || null,
      home_area: area.trim() || null,
      visibility,
      join_policy: join,
      color,
    }).eq("id", group.id);
    setMessage(error ? "Couldn't save. Names are 3 to 60 characters." : "Saved.");
    if (!error) onChanged();
  }

  async function remove() {
    if (!(await ask(`This deletes ${group.name}, its chat, and its invite links for everyone. It can't be undone.`, "Delete the group", { danger: true, mustType: group.name }))) return;
    const { error } = await getSupabase()!.from("groups").delete().eq("id", group.id);
    if (error) setMessage("Couldn't delete the group.");
    else onDeleted();
  }

  return (
    <section aria-labelledby="settings">
      <h2 id="settings">Group settings</h2>
      <form onSubmit={save} className="form">
        <label><span>Name</span><input required minLength={3} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label><span>Area</span><input maxLength={80} value={area} onChange={(e) => setArea(e.target.value)} /></label>
        <label><span>About the group</span><textarea maxLength={1000} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <fieldset>
          <legend>Who can find it</legend>
          <div className="seg">
            <button type="button" aria-pressed={visibility === "public"} onClick={() => setVisibility("public")}>Public</button>
            <button type="button" aria-pressed={visibility === "private"} onClick={() => setVisibility("private")}>Private</button>
          </div>
        </fieldset>
        {visibility === "public" && (
          <fieldset>
            <legend>How people join</legend>
            <div className="seg">
              <button type="button" aria-pressed={join === "request"} onClick={() => setJoin("request")}>They ask, you approve</button>
              <button type="button" aria-pressed={join === "open"} onClick={() => setJoin("open")}>Anyone can join</button>
            </div>
          </fieldset>
        )}
        <fieldset>
          <legend>Spot color</legend>
          <p className="hint">The group&apos;s spots wear this color on the map.</p>
          <div className="swatches" role="radiogroup" aria-label="Spot color">
            {GROUP_COLORS.map((c, i) => (
              <button
                key={c} type="button" role="radio" aria-checked={color === i} aria-label={GROUP_COLOR_NAMES[i]} title={GROUP_COLOR_NAMES[i]}
                className="swatch" style={{ background: ownerCss(c) }} onClick={() => setColor(i)}
              />
            ))}
          </div>
        </fieldset>
        <button type="submit" className="button">Save settings</button>
        {message && <p className="hint" role="status">{message}</p>}
      </form>
      <button type="button" className="link danger" onClick={remove}>Delete this group</button>
    </section>
  );
}
