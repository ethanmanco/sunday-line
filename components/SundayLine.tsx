"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import PersonRow from "@/components/profile/PersonRow";
import { CheckIcon, PlusIcon, ShareIcon } from "@/components/ActionIcons";
import RoadWeather from "@/components/RoadWeather";
import SkyLine from "@/components/SkyLine";
import SundayMeet from "@/components/SundayMeet";
import SundayReminder from "@/components/SundayReminder";
import { usePageOnMap } from "@/lib/usePageOnMap";
import RouteCameras, { camerasOn, GoAround, useBetweenRoads, useRouteCameras, viaOf } from "@/components/RouteCameras";
import RouteMaps, { RouteGo } from "@/components/RouteMaps";
import { appleParts, getRoute, getStopsPerRoad, googleParts, middle, routeMiles, routeOnMap, setRoute } from "@/lib/dayRoute";
import { dbSays } from "@/lib/dbErrors";
import { getSupabase } from "@/lib/supabase";
import { rememberAction, takeAction } from "@/lib/pendingAction";
import { posterFile } from "@/lib/storyPoster";
import { areaFor, isArea, isClose, savedSundayArea, thisSunday } from "@/lib/sundayLine";
import { sundayLabel } from "@/lib/time";
import { useGoing, useSundayLine } from "@/lib/useSundayLine";
import { useOpenTappedRoad } from "@/lib/useOpenTappedRoad";
import { ask } from "@/lib/ask";

/**
 * This Sunday's line (12.0): the week's drive for this part of the map, who's
 * in, and directions. The area comes from the link (?area=32_-94), or the one
 * saved on this device for the reminder, or where the map was, if it's zoomed in.
 */
export default function SundayLine() {
  const { ready, user, profile } = useAuth();
  const [area, setArea] = useState<string | null>(null);
  const sunday = useMemo(() => thisSunday(), []);
  const line = useSundayLine(area);
  const stops = useMemo(() => line?.stops ?? [], [line]);
  const onMap = useMemo(() => routeOnMap(stops), [stops]);
  const places = useMemo(() => stops.map(middle), [stops]);
  const shell = usePageOnMap(line === undefined ? null : "This Sunday's line", stops.length ? onMap : null);
  const cameras = useRouteCameras(stops);
  const [per] = useState(getStopsPerRoad);
  const between = useBetweenRoads(stops, per, cameras);
  const { going, reload } = useGoing(sunday, area, Boolean(user));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [poster, setPoster] = useState<string | null>(null);

  // The area, once (the map moves to show the line).
  const [needsPlace, setNeedsPlace] = useState(false);
  const bounds = shell?.bounds ?? null;
  const origin = shell?.origin;
  useEffect(() => {
    if (area) return;
    const fromLink = new URLSearchParams(window.location.search).get("area");
    const known = isArea(fromLink) ? fromLink : savedSundayArea();
    if (known) setArea(known);
    else if (bounds && origin) {
      if (isClose(bounds)) setArea(areaFor(origin));
      else setNeedsPlace(true);
    }
  }, [area, bounds, origin]);

  // A line road, from the list or the map, goes back to the line (12.2).
  const setBackTo = shell?.setBackTo;
  useEffect(() => {
    if (line && setBackTo) setBackTo({ href: `/sunday?area=${line.area}`, title: "Sunday Line", ids: line.stops.map((s) => s.id) });
  }, [line, setBackTo]);

  useOpenTappedRoad(stops.map((s) => s.id));

  async function setIn(on: boolean) {
    const sb = getSupabase();
    if (!sb || !area || !user) return;
    setBusy(true);
    setError(null);
    const { error: e } = on
      ? await sb.from("sunday_line_going").insert({ sunday, area })
      : await sb.from("sunday_line_going").delete().eq("sunday", sunday).eq("area", area).eq("user_id", user.id);
    setBusy(false);
    if (e && e.code !== "23505") {
      setError(dbSays(e, "limit") ? "You're in for 3 areas this Sunday already. Take one back first." : "Couldn't save that. Try again in a moment.");
    }
    await reload();
  }

  // Tapped "I'm in" before signing in: say so now, once (15.1).
  useEffect(() => {
    if (!area || !going || !user || !profile) return;
    if (takeAction("sunday", (a) => a.area === area) && !going.me) setIn(true);
    // setIn reads the latest state itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, going, user, profile]);

  if (!area && needsPlace) {
    return (
      <div className="page narrow">
        <h1>This Sunday&apos;s line</h1>
        <p>Pick a place first: find a town on the map or zoom in, then tap <b>Sunday&apos;s line</b>.</p>
        <p><Link href="/" className="button">Go to the map</Link></p>
      </div>
    );
  }
  if (line === undefined) return <div className="page narrow"><p>Finding this week&apos;s line...</p></div>;
  if (!line) {
    return (
      <div className="page narrow">
        <h1>This Sunday&apos;s line</h1>
        <p>No driver&apos;s roads around here to make a line from. Move the map somewhere else and open it again.</p>
        <p><Link href="/">Back to the map</Link></p>
      </div>
    );
  }

  // A story-sized picture of the line (13.12): shared through the phone's own share sheet, or saved.
  async function sharePoster() {
    setPoster("Drawing...");
    try {
      const file = await posterFile(stops, sunday, line?.place ?? null);
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: "This Sunday's line" });
        } catch {
          // Closed the share sheet.
        }
        setPoster(null);
        return;
      }
      const url = URL.createObjectURL(file);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setPoster("Saved the picture. Post it to your story from your photos.");
    } catch {
      setPoster("Couldn't make the picture on this device.");
    }
  }

  const miles = routeMiles(stops);
  const via = viaOf(between);
  const parts = googleParts(stops, null, per, via);
  const others = going ? going.count - (going.me ? 1 : 0) : 0;
  const inTap = { kind: "sunday" as const, area: line.area };

  return (
    <div className="page narrow day-route sunday-line">
      <div className="sunday-head">
        <h1>This Sunday&apos;s line</h1>
        {!ready || !going ? null : !user || !profile ? (
          <Link href={user ? "/me" : "/signin"} className="button" onClick={() => rememberAction(inTap, `/sunday?area=${line.area}`)}>I&apos;m in</Link>
        ) : (
          <button type="button" className={going.me ? "button ghost is-in" : "button"} disabled={busy} onClick={() => setIn(!going.me)} aria-pressed={going.me}>
            {going.me ? <><CheckIcon />You&apos;re in</> : <>I&apos;m in</>}
          </button>
        )}
      </div>
      <p className="lead">{sundayLabel(sunday)}{line.place ? ` · near ${line.place}` : ""}</p>

      <section className="sunday-going" aria-label="Who's in">
        <p className="fine" aria-live="polite">
          {!going ? "" : !user ? `${going.count ? `${going.count} ${going.count === 1 ? "is" : "are"} in. ` : ""}Sign in to say you're in.`
            : !profile ? "Set up your profile to say you're in."
            : going.count === 0 ? "Nobody's in yet. Be the first."
            : going.me ? (others ? `You and ${others} ${others === 1 ? "other" : "others"} are in.` : "You're in. Tap again to take it back.")
            : `${going.count} ${going.count === 1 ? "is" : "are"} in.`}
        </p>
        {error && <p className="hint warn" role="alert">{error}</p>}
        {going && going.people.length > 0 && (
          <ul className="people">
            {going.people.map((p) => <PersonRow key={p.username} person={p} />)}
          </ul>
        )}
      </section>

      <SkyLine at={places[0]} day={sunday} />
      <RoadWeather numbered points={places} />
      <ol className="route-stops">
        {stops.map((s, i) => (
          <li key={s.id}>
            <span className="route-num" aria-hidden="true">{i + 1}</span>
            <button type="button" className="route-name" onClick={() => shell?.selectRoad(s.id)}>
              <b>{s.name}</b>
              <span className="fine">{[s.near && `Near ${s.near.split(";")[0]}`, `${s.miles.toFixed(1)} mi`, s.reversed ? "driven end to start" : null, camerasOn(cameras, s.id)].filter(Boolean).join(" · ")}</span>
            </button>
            <span />
          </li>
        ))}
      </ol>
      <p className="fine">
        {stops.length} {stops.length === 1 ? "road" : "roads"}, {Math.round(miles.roads)} mi on them
        {stops.length > 1 && `, about ${Math.round(miles.between)} mi apart in a straight line (more by road)`}.
        Plan it before you go.
      </p>
      <RouteCameras found={cameras} stops={stops} between={between} />

      {user && profile && (
        <section className="plan-rows" aria-label="Plans">
          {going?.me && <SundayMeet sunday={sunday} area={line.area} place={line.place ?? null} stops={stops} userId={user.id} />}
          <SundayReminder area={line.area} userId={user.id} />
        </section>
      )}

      <RouteGo about="The whole route, from wherever you are">
        <GoAround between={between} />
        <RouteMaps google={parts} apple={appleParts(stops, null, per, via)} bare waiting={between.wanted && !between.around} />
        <p className="fine about-go">Apple Maps needs iOS 18.4 or later.</p>
      </RouteGo>
      <div className="route-acts">
        <button type="button" onClick={async () => {
          if (getRoute().length && !(await ask("Replace your day route with this Sunday's line?", "Replace"))) return;
          setRoute(stops);
          setCopied(true);
        }}>{copied ? <CheckIcon /> : <PlusIcon size={20} />}{copied ? "In your day route" : "Copy to day route"}</button>
        <button type="button" disabled={poster === "Drawing..."} onClick={sharePoster}><ShareIcon />{poster === "Drawing..." ? "Drawing..." : "Share as a story"}</button>
      </div>
      {poster && poster !== "Drawing..." && <p className="fine" role="status">{poster}</p>}

      <p className="panel-note fine">
        A new line every Sunday, picked from the best driver&apos;s roads around here. Everyone looking at this part of the
        map gets the same one, so &quot;I&apos;m in&quot; means the same drive.
      </p>
    </div>
  );
}
