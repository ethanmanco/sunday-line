"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import VehicleCard from "./VehicleCard";
import { openPhotos } from "@/components/PhotoViewer";
import ProfileSpots from "./ProfileSpots";
import { useOnReturn } from "@/lib/useOnReturn";
import { usePageOnMap } from "@/lib/usePageOnMap";
import type { Spot } from "@/lib/spots";
import { useAuth } from "@/components/AuthProvider";
import ProfileHeader, { type Counts } from "./ProfileHeader";
import PersonRow from "./PersonRow";
import RepLine from "./RepLine";
import DrivenRoads, { type Driven } from "./DrivenRoads";
import { fillMissingThumbs } from "@/lib/thumbs";
import {
  accountsEnabled, getSupabase, PROFILE_COLUMNS, signedMediaUrls, signedThumbUrls, sortPhotos,
  type FollowStatus, type Media, type Profile, type Vehicle, type VehiclePhoto,
  limitMessage,
} from "@/lib/supabase";
import { rememberAction, takeAction } from "@/lib/pendingAction";
import { ask } from "@/lib/ask";

type Tab = "garage" | "photos" | "spots" | "driven" | "followers" | "following";

export default function ProfileView({ username }: { username: string }) {
  const { ready, user, profile: me } = useAuth();
  const router = useRouter();
  const [vehiclePhotos, setVehiclePhotos] = useState<VehiclePhoto[]>([]);
  const [spots, setSpots] = useState<Spot[] | null>(null);
  // Roads their reviews say they drove (11.88).
  const [driven, setDriven] = useState<Driven[]>([]);
  // Public groups each profile spot is in (11.29).
  const [spotGroups, setSpotGroups] = useState<Record<string, { name: string; short_id: string }[]>>({});
  const [title, setTitle] = useState<string | null>(null);
  const shell = usePageOnMap(title, spots);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [follow, setFollow] = useState<FollowStatus | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [media, setMedia] = useState<Media[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  // Small copies for the photo grid (11.94).
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<Tab>("garage");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // load has answered for this account, so a Follow tapped before signing in can happen (15.1).
  const [checked, setChecked] = useState(false);

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    const { data: p, error } = await sb.from("profiles").select(PROFILE_COLUMNS).eq("username", username).maybeSingle();
    // No answer isn't "no such person": what's on the page stays.
    setFailed(!!error);
    if (error) return;
    if (!p) {
      setMissing(true);
      return;
    }
    const person = p as Profile;
    setMissing(false);
    setProfile(person);
    setTitle(`${person.display_name}'s spots`);
    const [c, v, vp, m, f, b] = await Promise.all([
      sb.rpc("follow_counts", { person: person.id }).single(),
      sb.from("vehicles").select("*").eq("user_id", person.id).order("sort").order("created_at"),
      sb.from("vehicle_photos").select("*").eq("user_id", person.id),
      sb.from("profile_media").select("*").eq("user_id", person.id).order("sort").order("created_at", { ascending: false }),
      user
        ? sb.from("follows").select("status").eq("follower_id", user.id).eq("followee_id", person.id).maybeSingle()
        : Promise.resolve({ data: null }),
      user
        ? sb.from("blocks").select("blocked_id").eq("blocker_id", user.id).eq("blocked_id", person.id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    setCounts((c.data as Counts | null) ?? null);
    const vs = (v.data as Vehicle[] | null) ?? [];
    const ms = (m.data as Media[] | null) ?? [];
    const vps = (vp.data as VehiclePhoto[] | null) ?? [];
    setVehicles(vs);
    setVehiclePhotos(vps);
    setMedia(ms);
    setFollow(((f.data as { status: FollowStatus } | null)?.status) ?? null);
    setBlocked(Boolean(b.data));
    if (user) setChecked(true);
    const mediaPaths = ms.map((x) => x.path);
    const [full, small] = await Promise.all([signedMediaUrls([...vps.map((x) => x.path), ...mediaPaths]), signedThumbUrls(mediaPaths)]);
    setUrls(full);
    setThumbs(small);
    // Your own photos from before small copies existed get one now.
    if (user?.id === person.id) {
      fillMissingThumbs(ms, small).then(async (made) => { if (made) setThumbs(await signedThumbUrls(mediaPaths)); });
    }
    // Public spots plus the ones the owner chose to show (the database decides).
    const [{ data: sp }, { data: pg }, { data: dr }] = await Promise.all([
      sb.rpc("profile_spots", { p_user: person.id }),
      sb.rpc("profile_spot_public_groups", { p_user: person.id }),
      sb.rpc("roads_driven", { p_user: person.id }),
    ]);
    setSpots((sp as Spot[] | null) ?? []);
    setDriven((dr as Driven[] | null) ?? []);
    const byId: Record<string, { name: string; short_id: string }[]> = {};
    for (const r of (pg as { spot_id: string; group_name: string; short_id: string }[] | null) ?? []) {
      (byId[r.spot_id] ??= []).push({ name: r.group_name, short_id: r.short_id });
    }
    setSpotGroups(byId);
  }, [username, user]);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  useOnReturn(load, ready);

  // Tapped Follow before signing in: follow now, once (15.1).
  useEffect(() => {
    if (!checked || !user || !me || !profile || user.id === profile.id) return;
    if (!takeAction("follow", (a) => a.username === profile.username) || follow || blocked) return;
    const sb = getSupabase();
    if (!sb) return;
    (async () => {
      setBusy(true);
      const { data, error } = await sb.from("follows").insert({ followee_id: profile.id }).select("status").single();
      setBusy(false);
      if (error) setError("Couldn't follow right now.");
      else {
        setFollow((data as { status: FollowStatus }).status);
        load();
      }
    })();
  }, [checked, user, me, profile, follow, blocked, load]);

  if (!accountsEnabled) {
    return <div className="page narrow"><h1>Profiles</h1><p>Accounts aren&apos;t switched on for this copy of the site yet.</p></div>;
  }
  if (missing) {
    return (
      <div className="page narrow">
        <h1>No one here</h1>
        <p>There&apos;s no profile called @{username}. <Link href="/">Back to the roads</Link></p>
      </div>
    );
  }
  if (!profile) {
    return (
      <div className="page narrow">
        {failed ? (
          <p role="alert">Couldn&apos;t load this profile. Check your connection. <button type="button" className="link" onClick={load}>Try again</button></p>
        ) : <p>Loading...</p>}
      </div>
    );
  }

  const isMe = user?.id === profile.id;
  const locked = profile.is_private && !isMe && follow !== "accepted";

  async function doFollow() {
    const sb = getSupabase();
    if (!sb || !profile) return;
    setBusy(true);
    setError(null);
    const { data, error } = await sb.from("follows").insert({ followee_id: profile.id }).select("status").single();
    setBusy(false);
    if (error) setError("Couldn't follow right now.");
    else {
      setFollow((data as { status: FollowStatus }).status);
      load();
    }
  }

  async function unfollow() {
    const sb = getSupabase();
    if (!sb || !profile || !user) return;
    if (follow === "accepted" && profile.is_private &&
      !(await ask(`Unfollow @${profile.username}? Their profile is private, so you'd have to ask again to follow.`, "Unfollow", { danger: true }))) return;
    setBusy(true);
    setError(null);
    const { error } = await sb.from("follows").delete().eq("follower_id", user.id).eq("followee_id", profile.id);
    setBusy(false);
    if (error) return setError("Couldn't unfollow. Try again.");
    setFollow(null);
    load();
  }

  async function message() {
    const sb = getSupabase();
    if (!sb || !profile) return;
    setBusy(true);
    setError(null);
    const { data, error } = await sb.rpc("start_direct", { p_user: profile.id });
    setBusy(false);
    if (error || !data) setError(limitMessage(error) ?? `@${profile.username} isn't taking messages from you right now.`);
    else router.push(`/messages/${data as string}`);
  }

  async function block() {
    const sb = getSupabase();
    if (!sb || !profile) return;
    if (!(await ask(`Block @${profile.username}? You'll stop following each other, and they won't be able to follow you or see your garage and photos. They aren't told.`, "Block", { danger: true }))) return;
    setBusy(true);
    setError(null);
    const { error } = await sb.from("blocks").insert({ blocked_id: profile.id });
    setBusy(false);
    if (error) return setError(`Couldn't block @${profile.username}. They aren't blocked yet. Try again.`);
    load();
  }

  async function unblock() {
    const sb = getSupabase();
    if (!sb || !profile || !user) return;
    setBusy(true);
    setError(null);
    const { error } = await sb.from("blocks").delete().eq("blocker_id", user.id).eq("blocked_id", profile.id);
    setBusy(false);
    if (error) return setError("Couldn't unblock. Try again.");
    load();
  }

  const followTap = { kind: "follow" as const, username: profile.username };
  let action: React.ReactNode = null;
  if (isMe) {
    action = (
      <>
        <Link href="/me" className="button ghost">Edit profile</Link>
        <Link href="/spots" className="button ghost">Your spots</Link>
      </>
    );
  }
  else if (!user) {
    action = (
      <Link href="/signin" className="button" onClick={() => rememberAction(followTap, `/u/${profile.username}`)}>Follow</Link>
    );
  } else if (!me) {
    action = <Link href="/me" className="button" onClick={() => rememberAction(followTap, `/u/${profile.username}`)}>Set up your profile to follow</Link>;
  }
  else if (blocked) action = <button type="button" className="button ghost" disabled={busy} onClick={unblock}>Unblock</button>;
  else if (follow === "accepted") {
    action = <button type="button" className="button ghost" disabled={busy} onClick={unfollow}>Following</button>;
  } else if (follow === "pending") {
    action = <button type="button" className="button ghost" disabled={busy} onClick={unfollow}>Requested</button>;
  } else action = <button type="button" className="button" disabled={busy} onClick={doFollow}>Follow</button>;
  const canMessage = user && me && !isMe && !blocked && profile.dm_policy !== "nobody";
  if (canMessage) {
    action = (
      <>
        {action}
        <button type="button" className="button ghost" disabled={busy} onClick={message}>Message</button>
      </>
    );
  }

  // Four tabs fit on a phone (11.93): followers and following open from the
  // counts instead, and visitors don't see tabs with nothing in them.
  const sections = ([
    ["garage", "Garage", vehicles.length],
    ["photos", "Photos", media.length],
    ["spots", "Spots", spots?.length ?? 0],
    ["driven", "Roads", driven.length],
  ] as [Tab, string, number][]).filter(([, , n]) => isMe || n > 0);
  const listOpen = tab === "followers" || tab === "following" ? tab : null;
  const shown: Tab | null = listOpen ?? (sections.some(([k]) => k === tab) ? tab : sections[0]?.[0] ?? null);
  const open = !blocked && !locked;

  return (
    <div className="page profile">
      <ProfileHeader profile={profile} counts={counts} listOpen={listOpen}
        openList={open ? (which) => setTab(tab === which ? sections[0]?.[0] ?? "garage" : which) : undefined}>
        {action}
      </ProfileHeader>
      {!blocked && <RepLine userId={profile.id} isMe={isMe} />}
      {error && <p className="hint warn" role="alert">{error}</p>}
      {follow === "accepted" && !blocked && (
        <p className="fine">Tap Following to unfollow.</p>
      )}
      {follow === "pending" && (
        <p className="fine">Waiting for @{profile.username} to approve. Tap Requested to cancel.</p>
      )}

      {blocked ? (
        <p className="panel-note">You blocked @{profile.username}. They can&apos;t follow you or see your garage and photos.</p>
      ) : locked ? (
        <p className="panel-note">
          This profile is private.{" "}
          {follow === "pending"
            ? `Once @${profile.username} approves, you'll see their garage, photos, and who they follow.`
            : `${user && me ? "Follow to ask for access to" : "Approved followers see"} their garage, photos, and who they follow.`}
        </p>
      ) : (
        <>
          {sections.length > 0 && (
            <div className="tabs" role="tablist" aria-label="Profile sections">
              {sections.map(([k, label, n]) => (
                <button key={k} type="button" role="tab" aria-selected={shown === k} onClick={() => setTab(k)}>{label} ({n})</button>
              ))}
            </div>
          )}
          <div role={listOpen ? undefined : "tabpanel"}>
            {listOpen && (
              <div className="list-head">
                <h2>{listOpen === "followers" ? "Followers" : "Following"}</h2>
                <button type="button" className="link" onClick={() => setTab(sections[0]?.[0] ?? "garage")}>Close</button>
              </div>
            )}
            {shown === "garage" && <Garage vehicles={vehicles} photos={vehiclePhotos} urls={urls} isMe={isMe} />}
            {shown === "photos" && <Photos media={media} urls={urls} thumbs={thumbs} isMe={isMe} />}
            {shown === "spots" && <ProfileSpots spots={spots} groups={spotGroups} isMe={isMe} onFocus={(id) => shell?.focusSpot(id)} />}
            {shown === "driven" && <DrivenRoads driven={driven} isMe={isMe} name={profile.display_name} />}
            {shown === "followers" && <FollowList personId={profile.id} direction="followers" />}
            {shown === "following" && <FollowList personId={profile.id} direction="following" />}
            {shown === null && spots !== null && <p className="fine">Nothing on {profile.display_name}&apos;s profile yet.</p>}
          </div>
        </>
      )}

      {user && me && !isMe && !blocked && (
        <p className="fine block-line">
          <button type="button" className="link" onClick={block} disabled={busy}>Block @{profile.username}</button>
        </p>
      )}
    </div>
  );
}

function Garage({ vehicles, photos, urls, isMe }: {
  vehicles: Vehicle[];
  photos: VehiclePhoto[];
  urls: Record<string, string>;
  isMe: boolean;
}) {
  if (!vehicles.length) {
    return <p className="fine">{isMe ? <>Nothing in your garage yet. <Link href="/me#garage">Add a vehicle</Link></> : "Nothing in the garage yet."}</p>;
  }
  return (
    <ul className="garage">
      {vehicles.map((v) => (
        <VehicleCard key={v.id} vehicle={v} photos={sortPhotos(photos.filter((p) => p.vehicle_id === v.id))} urls={urls} />
      ))}
    </ul>
  );
}

function Photos({ media, urls, thumbs, isMe }: { media: Media[]; urls: Record<string, string>; thumbs: Record<string, string>; isMe: boolean }) {
  if (!media.length) {
    return <p className="fine">{isMe ? <>No photos yet. <Link href="/me#photos">Add some</Link></> : "No photos yet."}</p>;
  }
  // A tight three-across grid; captions show in the full-screen viewer (11.93).
  const shown = media.filter((x) => urls[x.path]);
  const set = shown.map((x, i) => ({ src: urls[x.path], alt: x.caption ?? `Photo ${i + 1} of ${shown.length}`, caption: x.caption }));
  return (
    <ul className="gallery">
      {shown.map((m, i) => (
        <li key={m.id}>
          <button type="button" className="photo-button" onClick={() => openPhotos(set, i)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={thumbs[m.path] ?? urls[m.path]} alt={set[i].alt} loading="lazy" decoding="async" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function FollowList({ personId, direction }: { personId: string; direction: "followers" | "following" }) {
  const [people, setPeople] = useState<Profile[] | null>(null);
  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    const q =
      direction === "followers"
        ? sb.from("follows").select(`person:profiles!follows_follower_id_fkey(${PROFILE_COLUMNS})`).eq("followee_id", personId)
        : sb.from("follows").select(`person:profiles!follows_followee_id_fkey(${PROFILE_COLUMNS})`).eq("follower_id", personId);
    q.eq("status", "accepted").order("created_at", { ascending: false }).limit(200).then(({ data }) => {
      setPeople(((data as unknown as { person: Profile | null }[]) ?? []).flatMap((r) => (r.person ? [r.person] : [])));
    });
  }, [personId, direction]);
  if (!people) return <p className="fine">Loading...</p>;
  if (!people.length) return <p className="fine">{direction === "followers" ? "No followers yet." : "Not following anyone yet."}</p>;
  return <ul className="people">{people.map((p) => <PersonRow key={p.id} person={p} />)}</ul>;
}
