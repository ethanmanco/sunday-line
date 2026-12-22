"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import Thread from "@/components/messages/Thread";
import GroupManage from "./GroupManage";
import GroupMembers from "./GroupMembers";
import GroupSpots from "./GroupSpots";
import type { PickOnMap } from "./SavedSpotPicker";
import GroupVisitorInfo from "./GroupVisitorInfo";
import GroupEvents from "@/components/events/GroupEvents";
import { openPhoto } from "@/components/PhotoViewer";
import { usePageOnMap } from "@/lib/usePageOnMap";
import { linkedSpots, type Spot } from "@/lib/spots";
import { can, myMembership, type Membership } from "@/lib/groups";
import { dbSays, REMOVED_TEXT } from "@/lib/dbErrors";
import { useAction, type FailText } from "@/lib/useAction";
import { useOnReturn } from "@/lib/useOnReturn";
import { accountsEnabled, getSupabase, rememberReturn, signedGroupUrls, type Group } from "@/lib/supabase";
import { rememberAction, takeAction } from "@/lib/pendingAction";

const joinFail: FailText = (e) => (dbSays(e, "removed") ? REMOVED_TEXT : "Couldn't join right now.");

type Tab = "events" | "spots" | "chat" | "members" | "manage";

export default function GroupView({ shortId }: { shortId: string }) {
  const router = useRouter();
  const { ready, user, profile } = useAuth();
  const [group, setGroup] = useState<Group | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [me, setMe] = useState<Membership | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [requested, setRequested] = useState(false);
  const [chatId, setChatId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(() => {
    const t = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("tab");
    return t === "spots" || t === "chat" || t === "members" || t === "manage" ? t : "events";
  });
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [mapSpots, setMapSpots] = useState<Spot[] | null>(null);
  // Picking from your saved spots shows those instead (plan 72).
  const [picking, setPicking] = useState<PickOnMap | null>(null);
  const shell = usePageOnMap(group?.name ?? null, picking?.spots ?? mapSpots, picking?.onTap);
  const tabsRef = useRef<HTMLDivElement>(null);
  // The chat fills the panel (phones: the whole sheet): tabs at the top, the
  // message box at the bottom edge, no space under it (11.46, 11.47).
  const chatOpen = tab === "chat";
  const isSheet = shell?.isSheet ?? false;
  const setSheet = shell?.setSheet;
  useEffect(() => {
    if (!chatOpen) return;
    if (isSheet && setSheet) setSheet("full");
    const t = setTimeout(() => tabsRef.current?.scrollIntoView({ block: "start" }), isSheet ? 250 : 0);
    return () => clearTimeout(t);
  }, [chatOpen, isSheet, setSheet]);

  // The page's map: accepted spots for members; ones on the public map for everyone else.
  const loadMap = useCallback(async (groupId: string, member: boolean) => {
    const sb = getSupabase();
    if (!sb) return;
    const { data } = await sb.from("spot_groups").select("status, spot:spots!inner(*)")
      .eq("group_id", groupId).eq("status", "accepted").limit(500);
    const list = linkedSpots(data);
    setMapSpots(member ? list : list.filter((s) => s.public_status === "approved"));
  }, []);
  const [asking, setAsking] = useState(false);
  // load has answered, so a Join tapped before signing in can happen.
  const [checked, setChecked] = useState(false);
  const [note, setNote] = useState("");
  const { busy, error, run } = useAction();

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    const { data, error } = await sb.from("groups").select("*").eq("short_id", shortId).maybeSingle();
    // No answer isn't "no such group": what's on the page stays.
    setFailed(!!error);
    if (error) return;
    if (!data) {
      setMissing(true);
      return;
    }
    const g = data as Group;
    setMissing(false);
    setGroup(g);
    signedGroupUrls([g.avatar_path, g.banner_path]).then(setUrls);
    const [c, m, r, conv] = await Promise.all([
      sb.rpc("group_member_count", { p_group: g.id }),
      user ? myMembership(sb, g.id, user.id) : Promise.resolve(null),
      user
        ? sb.from("join_requests").select("group_id").eq("group_id", g.id).eq("user_id", user.id).maybeSingle()
        : Promise.resolve({ data: null }),
      // The chat is members-only; signed-out visitors don't ask (it was a 401 in the console).
      user ? sb.from("conversations").select("id").eq("group_id", g.id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    setCount((c.data as number | null) ?? null);
    setMe(m);
    setRequested(Boolean(r.data));
    setChatId(((conv.data as { id: string } | null)?.id) ?? null);
    await loadMap(g.id, Boolean(m));
    setChecked(true);
  }, [shortId, user, loadMap]);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  useOnReturn(load, ready);

  // Tapped Join before signing in: join now (open groups) or open the request (15.1).
  useEffect(() => {
    if (!checked || !group || !user || !profile) return;
    if (!takeAction("join", (a) => a.group === group.short_id) || me || requested) return;
    if (group.join_policy === "open") {
      const sb = getSupabase();
      if (sb) run(() => sb.rpc("join_group", { p_group: group.id }), joinFail).then(load);
    } else setAsking(true);
  }, [checked, group, user, profile, me, requested, run, load]);

  if (!accountsEnabled) return <div className="page narrow"><h1>Groups</h1><p>Accounts aren&apos;t switched on yet.</p></div>;
  if (missing) {
    return (
      <div className="page narrow">
        <h1>Group not found</h1>
        <p>
          It may be private (members only) or it no longer exists.
          {!user && <> <Link href="/signin" onClick={() => rememberReturn(`/g/${shortId}`)}>Sign in</Link> if you&apos;re a member.</>}
        </p>
        <p><Link href="/groups">Find a group</Link></p>
      </div>
    );
  }
  if (!group) {
    return (
      <div className="page narrow">
        {failed ? (
          <p role="alert">Couldn&apos;t load this group. Check your connection. <button type="button" className="link" onClick={load}>Try again</button></p>
        ) : <p>Loading...</p>}
      </div>
    );
  }

  const g = group;

  async function act(fn: () => PromiseLike<{ error: unknown }>, fail: FailText) {
    await run(fn, fail);
    await load();
  }

  const sb = getSupabase()!;
  const join = () => act(() => sb.rpc("join_group", { p_group: g.id }), joinFail);
  const ask = () =>
    act(() => sb.from("join_requests").insert({ group_id: g.id, message: note.trim() || null }), "Couldn't send the request.").then(() => setAsking(false));
  const withdraw = () => act(() => sb.from("join_requests").delete().eq("group_id", g.id).eq("user_id", user!.id), "Couldn't withdraw.");
  const leave = async () => {
    if (!window.confirm(`Leave ${g.name}? You'll lose the group chat and your RSVPs to its coming meets.${
      g.visibility === "private" ? " The spots you shared here come off the group too." : ""}`)) return;
    const ok = await run(() => sb.from("group_members").delete().eq("group_id", g.id).eq("user_id", user!.id), "Couldn't leave.");
    // A private group can't be seen from outside: "Group not found" would look like something broke.
    if (ok && g.visibility === "private") return router.replace("/groups");
    await load();
  };

  const joinTap = { kind: "join" as const, group: g.short_id, name: g.name.slice(0, 80) };
  let action: React.ReactNode = null;
  if (!user) {
    action = <Link href="/signin" className="button" onClick={() => rememberAction(joinTap, `/g/${g.short_id}`)}>Sign in to join</Link>;
  } else if (!profile) {
    action = <Link href="/me" className="button" onClick={() => rememberAction(joinTap, `/g/${g.short_id}`)}>Set up your profile to join</Link>;
  } else if (me) {
    action = me.role === "organizer" ? <span className="tag">Organizer</span> : (
      <button type="button" className="button ghost small" disabled={busy} onClick={leave}>Leave group</button>
    );
  } else if (g.join_policy === "open") {
    action = <button type="button" className="button" disabled={busy} onClick={join}>Join</button>;
  } else if (requested) {
    action = <button type="button" className="button ghost" disabled={busy} onClick={withdraw}>Requested</button>;
  } else {
    action = <button type="button" className="button" disabled={busy} onClick={() => setAsking(true)} aria-expanded={asking}>Ask to join</button>;
  }

  const bannerUrl = g.banner_path ? urls[g.banner_path] : undefined;
  const avatarUrl = g.avatar_path ? urls[g.avatar_path] : undefined;
  const manages = can(me, "approve") || can(me, "invites");

  return (
    <div className="page group">
      {/* Laid out like a profile (11.93): the button beside the picture, a back arrow on the banner. */}
      <header className="group-head">
        <Link href="/groups" className="banner-back" aria-label="All groups">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </Link>
        {bannerUrl ? (
          <button type="button" className="banner banner-button" style={{ backgroundImage: `url("${bannerUrl}")` }}
            aria-label={`View the ${g.name} banner`} onClick={() => openPhoto(bannerUrl, `${g.name} banner`)} />
        ) : (
          <div className="banner" />
        )}
        <div className="group-id">
          {avatarUrl ? (
            <button type="button" className="avatar-button square" aria-label={`View the ${g.name} picture`}
              onClick={() => openPhoto(avatarUrl, `${g.name} picture`)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={avatarUrl} alt="" className="group-avatar big" width={88} height={88} />
            </button>
          ) : (
            <span className="group-mark big" aria-hidden="true">{g.name.trim()[0]?.toUpperCase()}</span>
          )}
          <div className="profile-actions">{action}</div>
        </div>
        <h1>{g.name}</h1>
        <p className="handle">
          {[g.home_area, g.visibility === "private" ? "Private group" : "Public group", count !== null ? `${count} ${count === 1 ? "member" : "members"}` : null]
            .filter(Boolean).join(" · ")}
        </p>
        {g.description && <p className="bio">{g.description}</p>}
        {requested && !me && <p className="fine">Waiting for the organizers to approve. Tap Requested to withdraw.</p>}
        {asking && !me && (
          <div className="form rate">
            <label>
              <span>Note to the organizers (optional)</span>
              <textarea maxLength={300} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you drive, who you know in the group" />
            </label>
            <div className="row">
              <button type="button" className="button" disabled={busy} onClick={ask}>Send request</button>
              <button type="button" className="button ghost" onClick={() => setAsking(false)}>Cancel</button>
            </div>
          </div>
        )}
        {error && <p className="hint warn" role="alert">{error}</p>}
      </header>

      {me ? (
        <>
          <div ref={tabsRef} className="tabs" role="tablist" aria-label="Group sections">
            {([["events", "Events"], ["spots", "Spots"], ["chat", "Chat"], ["members", "Members"], ...(manages ? [["manage", "Manage"]] : [])] as [Tab, string][]).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>
          <div role="tabpanel">
            {tab === "events" && <GroupEvents group={g} me={me} myId={user!.id} />}
            {tab === "spots" && (
              <GroupSpots group={g} me={me} myId={user!.id}
                onFocus={(id) => shell?.focusSpot(id)} onChanged={() => loadMap(g.id, true)} onPicking={setPicking} />
            )}
            {tab === "chat" && chatId && <Thread conversationId={chatId} embedded />}
            {tab === "members" && <GroupMembers group={g} me={me} myId={user!.id} onChanged={load} />}
            {tab === "manage" && manages && (
              <GroupManage group={g} me={me} urls={urls} onChanged={load} onDeleted={() => router.replace("/groups")} />
            )}
          </div>
        </>
      ) : (
        <>
          <GroupVisitorInfo group={g} />
          <p className="panel-note">Join to see the group&apos;s events, meet spots, chat, and who&apos;s in it.</p>
          <GroupSpots group={g} me={null} myId={user?.id ?? null}
            onFocus={(id) => shell?.focusSpot(id)} onChanged={() => loadMap(g.id, false)} />
        </>
      )}
    </div>
  );
}
