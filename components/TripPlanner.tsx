"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckIcon, FlipIcon, HereIcon, PlusIcon, ShareIcon } from "@/components/ActionIcons";
import PlacePick from "@/components/PlacePick";
import { RouteGo } from "@/components/RouteMaps";
import { ask } from "@/lib/ask";
import { TRIPS_ON } from "@/lib/config";
import { getRoute, MAX_STOPS, routeOnMap, setRoute } from "@/lib/dayRoute";
import { useMapShell, type LL } from "@/lib/mapShell";
import { loadPlaces, type Places } from "@/lib/places";
import { asStop, drive, planTrip, TripFailed, type Drive, type Trip, type TripError } from "@/lib/planTrip";
import { roadHeading } from "@/lib/nicknames";
import { haversineMi } from "@/lib/roads";
import { PUBLIC_COLOR } from "@/lib/spots";
import { MAX_VIAS, maxPicks, minutes, tripLinks, type TripRoad } from "@/lib/trip";
import { linkedTown, linkedTrip, townFor, writeTrip } from "@/lib/tripLink";
import { keepTrip, keptTrip, useTripAsks, type TripPlace } from "@/lib/tripTo";
import { useOpenTappedRoad } from "@/lib/useOpenTappedRoad";
import { usePageOnMap } from "@/lib/usePageOnMap";

/** Minutes to spare: from, to, and the step between. */
const LEAST = 15;
const MOST = 180;
const STEP = 15;

const SAY: Record<TripError, string> = {
  far: "That's too far for this. Try places within 500 miles of each other, stops included.",
  off: "This isn't switched on yet.",
  busy: "A lot of trips are being planned right now. Try again in a minute.",
  limit: "Today's free trip planning is used up. It starts again tomorrow.",
  "no-way": "Couldn't find a way to drive between those places.",
  failed: "Couldn't work out that trip. Check your connection and try again.",
};

/** Your location as the start: the town nearest it. Your own spot never leaves the device (plan 121). */
function startHere(d: Places, at: LL): TripPlace {
  let best = d.places[0];
  let far = Infinity;
  for (const p of d.places) {
    // Rough first: a real distance for every town in the country isn't needed.
    if (Math.abs(p[3] - at[1]) > 1.5 || Math.abs(p[2] - at[0]) > 2) continue;
    const mi = haversineMi(at, [p[2], p[3]]);
    if (mi < far) [far, best] = [mi, p];
  }
  return { label: "Your location", me: `${best[0]}, ${best[1]}`, point: [best[2], best[3]] };
}
/** Anywhere but the start, your location is the town it stands for: directions can't end at a spot we don't have. */
const asTown = (p: TripPlace | null) => (p?.me ? { label: p.me, point: p.point } : p);

/** Asked for your location here once per visit, not each time the page opens (plan 159). */
let askedHere = false;

/** The form, started over when the search asks for a new destination (plan 148). */
export default function TripPlanner() {
  return <Planner key={useTripAsks()} />;
}

/**
 * Good roads along the way (plan 121): two towns and the time to spare, and the
 * roads between them worth the detour, with what each one adds.
 */
function Planner() {
  const map = useMapShell();
  const [kept] = useState(keptTrip);
  const [from, setFrom] = useState<TripPlace | null>(kept?.from ?? null);
  // A town just searched for on the map is likely where you're going.
  const [to, setTo] = useState<TripPlace | null>(() => kept?.to ?? (map?.placeName ? { label: map.placeName, point: map.origin } : null));
  const [via, setVia] = useState<(TripPlace | null)[]>(kept?.via ?? []);
  // A box just added is ready to type in.
  const [fresh, setFresh] = useState(false);
  const [extra, setExtra] = useState(kept?.extra ?? 30);
  const [trip, setTrip] = useState<Trip | null>(kept?.trip ?? null);
  const [picks, setPicks] = useState<number[]>(kept?.picks ?? []);
  const [way, setWay] = useState<Drive | null>(kept?.drive ?? null);
  // The two places fold to one line once there are roads to look at.
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<TripError | null>(null);
  const [added, setAdded] = useState("");
  const [full, setFull] = useState(false);
  const work = useRef<AbortController | null>(null);
  // The roads a shared link came with: picked when its trip is worked out, if they still fit (plan 163).
  const sent = useRef<string[]>([]);

  useEffect(() => {
    keepTrip({ from, to, via, extra, trip, picks, drive: way });
  }, [from, to, via, extra, trip, picks, way]);
  useEffect(() => () => work.current?.abort(), []);

  // The picked roads in driving order, then the rest worth a detour, then ones already on the way.
  const legs = way?.legs ?? [];
  const shown = useMemo(() => {
    if (!trip) return null;
    const on = way?.legs ?? [];
    const rest = trip.worth.filter((d) => !on.some((l) => l.i === d.i));
    return [
      ...routeOnMap(on.map((l) => asStop(trip.near[l.i], l.reversed))).map((s) => ({ ...s, colors: [PUBLIC_COLOR] })),
      ...routeOnMap([...rest.map((d) => trip.near[d.i]), ...trip.onWay].map((r) => asStop(r)), false),
    ];
  }, [trip, way]);
  const shell = usePageOnMap(trip ? "Along the way" : null, shown, undefined, way?.way.line ?? trip?.fastest.line ?? null);
  // Phones: the form gets the whole screen, with room for the list of places.
  const setSheet = shell?.setSheet;
  useEffect(() => {
    if (!keptTrip()?.trip) setSheet?.("full");
  }, [setSheet]);
  useOpenTappedRoad(shown?.map((s) => s.id) ?? []);
  const setBackTo = shell?.setBackTo;
  useEffect(() => {
    if (setBackTo && shown?.length) setBackTo({ href: "/trip", title: "Along the way", ids: shown.map((s) => s.id) });
  }, [shown, setBackTo]);

  /**
   * Route the picked roads. The list and the map keep the last drive until the new one is in.
   * `fit`: roads picked for them, so when the drive takes well over the time to spare, the last (least for its time) goes.
   */
  const route = useCallback(async (t: Trip, list: number[], fit = false) => {
    work.current?.abort();
    const mine = (work.current = new AbortController());
    setChecking(true);
    setError(null);
    try {
      let d = await drive(t, list, mine.signal);
      while (fit && list.length > 1 && d.added > t.extra + 5) {
        list = list.slice(0, -1);
        d = await drive(t, list, mine.signal);
      }
      if (mine.signal.aborted) return;
      setPicks(list);
      setWay(d);
    } catch (e) {
      if (!mine.signal.aborted) {
        setWay(null);
        setError(e instanceof TripFailed ? e.why : "failed");
      }
    } finally {
      if (!mine.signal.aborted) setChecking(false);
    }
  }, []);

  const plan = useCallback(async (a: TripPlace, b: TripPlace, between: (TripPlace | null)[], spare: number) => {
    work.current?.abort();
    const mine = (work.current = new AbortController());
    setBusy(true);
    setChecking(false);
    setError(null);
    setAdded("");
    try {
      const t = await planTrip([a, ...between.filter((p) => p !== null), b], spare, mine.signal);
      if (mine.signal.aborted) return;
      setTrip(t);
      setEditing(false);
      const theirs = t.worth.filter((d) => sent.current.includes(t.near[d.i].road.id)).map((d) => d.i);
      sent.current = [];
      const list = theirs.length ? theirs : t.mix;
      setPicks(list);
      setWay(null);
      setBusy(false);
      await route(t, list, true);
    } catch (e) {
      if (mine.signal.aborted) return;
      setTrip(null);
      setWay(null);
      setError(e instanceof TripFailed ? e.why : "failed");
    } finally {
      if (work.current === mine) setBusy(false);
    }
  }, [route]);

  const names = (list: (TripPlace | null)[]) => list.flatMap((p) => (p ? [`${p.label} ${p.point}`] : [])).join("|");
  function set(a: TripPlace | null, b: TripPlace | null, spare = extra, between = via) {
    setFrom(a);
    setTo(b);
    setVia(between);
    setExtra(spare);
    // A new start, stop or end is a new trip: the old one's roads go. It's worked out on a tap.
    if (names([a]) !== names([from]) || names([b]) !== names([to]) || names(between) !== names(via)) {
      work.current?.abort();
      sent.current = [];
      setTrip(null);
      setWay(null);
      setBusy(false);
      setError(null);
    }
  }

  // More or less time: a trip that's up is worked out again once the slider rests.
  const redo = trip && from && to && trip.extra !== extra ? () => plan(from, to, via, extra) : null;
  const again = useRef(redo);
  again.current = redo;
  const stale = redo !== null;
  useEffect(() => {
    if (!stale) return;
    const t = setTimeout(() => again.current?.(), 450);
    return () => clearTimeout(t);
  }, [stale, extra]);

  // Trips start from where you are (plan 153), once that's known, unless another start was picked.
  const [wantMe, setWantMe] = useState(false);
  // The map's own fix, but not a town searched for there: that's where you're going.
  const onMap = shell?.usingMyLocation && !shell.placeName ? shell.origin : null;
  const [found, setFound] = useState<LL | null>(null);
  const mine = onMap ?? found;
  const known = mine?.join();
  const [asking, setAsking] = useState(false);
  // The map may not have asked (a link straight here, a first visit, or a town searched for). The browser asks
  // here too, where it's clear what it's for, unless the answer was no already (plan 159).
  const need = !onMap && !from;
  useEffect(() => {
    if (!need || !TRIPS_ON || !navigator.geolocation || linkedTrip(window.location)) return;
    let live = true;
    const find = (state: PermissionState) => {
      if (!live || state === "denied" || (state === "prompt" && askedHere)) return;
      askedHere = true;
      setAsking(true);
      navigator.geolocation.getCurrentPosition(
        (at) => {
          if (!live) return;
          setAsking(false);
          setFound([at.coords.longitude, at.coords.latitude]);
        },
        () => live && setAsking(false),
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 },
      );
    };
    if (navigator.permissions?.query) navigator.permissions.query({ name: "geolocation" }).then((p) => find(p.state)).catch(() => find("prompt"));
    else find("prompt");
    return () => {
      live = false;
      setAsking(false);
    };
  }, [need]);
  // Someone who has been in the From box is choosing for themselves.
  const touched = useRef(false);
  // Opened from a shared link: its towns and time are filled in, and a tap finds the roads (plan 160).
  // It doesn't look by itself: everyone shares one day's worth of free trip planning.
  useEffect(() => {
    let live = true;
    const open = () => {
      const link = linkedTrip(window.location);
      if (!link) return;
      touched.current = true;
      loadPlaces().then((d) => {
        if (!live) return;
        window.history.replaceState(window.history.state, "", "/trip");
        work.current?.abort();
        setTrip(null);
        setWay(null);
        setVia([]);
        setBusy(false);
        setError(null);
        setFrom(linkedTown(d, link.from));
        setTo(linkedTown(d, link.to));
        setExtra(link.extra);
        sent.current = link.roads;
      }).catch(() => {});
    };
    open();
    // The page was already open here: only the part after the # changes, and nothing reloads.
    window.addEventListener("hashchange", open);
    return () => {
      live = false;
      window.removeEventListener("hashchange", open);
    };
  }, []);
  const start = useRef<(d: Places, at: LL) => void>(() => {});
  start.current = (d, at) => {
    if (!wantMe && (touched.current || (from && (!from.me || trip)))) return;
    setWantMe(false);
    set(startHere(d, at), to);
  };
  useEffect(() => {
    if (!mine) return;
    let live = true;
    loadPlaces().then((d) => live && start.current(d, mine)).catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known, wantMe]);

  const stopsSet = via.filter((p) => p !== null);
  // Towns in full, a road or address by its name alone.
  const short = (p: TripPlace) => (p.road || p.line || p.label.split(",").length > 2 ? p.label.split(",")[0] : p.label);
  const most = maxPicks(trip?.vias.length ?? 0);
  function toggle(i: number) {
    if (!trip) return;
    const next = picks.includes(i) ? picks.filter((x) => x !== i) : [...picks, i];
    setFull(next.length > most);
    if (next.length > most) return;
    setPicks(next);
    setAdded("");
    route(trip, next);
  }

  function addAll() {
    if (!trip) return;
    const list = getRoute();
    const fresh = legs.map((l) => asStop(trip.near[l.i], l.reversed)).filter((s) => !list.some((x) => x.id === s.id));
    if (list.length + fresh.length > MAX_STOPS) return setAdded(`A day route holds ${MAX_STOPS} roads.`);
    setRoute([...list, ...fresh]);
    setAdded("In your day route.");
  }

  /** A link to this trip, by its towns: never an address, a road, or where they are (plan 163). */
  async function share() {
    if (!from || !to) return;
    let url = "";
    let title = "";
    try {
      const d = await loadPlaces();
      const a = townFor(d, from), b = townFor(d, to);
      if (!a || !b) return;
      if (a.slug === b.slug) return setAdded("This trip starts and ends by the same town, so there's no link for it.");
      const same = a.exact && b.exact && !stopsSet.length;
      const roads = legs.map((l) => trip!.near[l.i].road.id).filter((id) => /^[a-f0-9]{12}$/.test(id));
      url = `${window.location.origin}/trip/${writeTrip({ from: a.slug, to: b.slug, extra, added: same && way ? Math.round(way.added) : null, roads })}`;
      title = `${a.label} to ${b.label}, the good way`;
      // Say so when the link isn't quite this trip.
      setAdded(a.exact && b.exact && !from.me ? (stopsSet.length ? "The link leaves out your stops." : "")
        : `The link says ${a.label} to ${b.label}, the nearest towns${stopsSet.length ? ", without your stops" : ""}.`);
    } catch {
      return setAdded("Couldn't make the link. Check your connection and try again.");
    }
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setAdded((s) => `Link copied. ${s}`.trim());
    } catch {
      await ask("Copy this link", "Done", { copy: url });
    }
  }

  if (!TRIPS_ON) return <div className="page narrow"><h1>Good roads along the way</h1><p>{SAY.off}</p></div>;

  const about = (r: TripRoad) => [roadHeading(r.road).also, `${r.part ? `${r.part.toFixed(1)} of ` : ""}${r.miles.toFixed(1)}\u00a0mi`, r.road.near && `near ${r.road.near.split(";")[0]}`, r.road.state].filter(Boolean).join(" · ");
  const good = legs.reduce((t, l) => t + (trip?.near[l.i].miles ?? 0), 0);
  // Picked first, in the order they're driven.
  const order = trip ? [...legs.map((l) => trip.worth.find((d) => d.i === l.i)!), ...trip.worth.filter((d) => !legs.some((l) => l.i === d.i))] : [];

  return (
    <div className="page narrow day-route trip">
      <h1>Good roads along the way</h1>
      {trip && !editing && from && to ? (
        <p className="trip-from">
          <span>{short(from)} to {short(to)}{stopsSet.length > 0 && <span className="fine">By way of {stopsSet.map((p) => p.label.split(",")[0]).join(", ")}</span>}</span>
          <button type="button" className="link" onClick={() => setEditing(true)}>Change</button>
        </p>
      ) : <p>Going somewhere? Find the roads worth a detour.</p>}
      <form onSubmit={(e) => { e.preventDefault(); if (from && to) plan(from, to, via, extra); }}>
        {(!trip || editing) && <><div className="trip-ends" onFocus={(e) => { if (e.target === e.currentTarget.querySelector("input")) touched.current = true; }}>
          <PlacePick label="From" value={from} near={to?.point} onPick={(p) => set(p, to)} />
          {via.map((p, n) => (
            <PlacePick key={n} label={`Stop ${n + 1}`} value={p} near={(from ?? to)?.point} focus={fresh && n === via.length - 1}
              onPick={(q) => set(from, to, extra, via.map((x, k) => (k === n ? q : x)))}
              onRemove={() => { setFresh(false); set(from, to, extra, via.filter((_, k) => k !== n)); }} />
          ))}
          <PlacePick label="To" value={to} near={from?.point} onPick={(p) => set(from, p)} />
        </div>
        <p className="trip-tools">
          {shell && !from?.me && (
            <button type="button" className="button ghost small" onClick={() => { setWantMe(true); if (!mine) shell.locateMe(); }}>
              <HereIcon />{asking || (shell.locating && wantMe) ? "Finding you..." : "Use my location"}
            </button>
          )}
          {via.length < MAX_VIAS && <button type="button" className="button ghost small" onClick={() => { setFresh(true); setVia([...via, null]); }}><PlusIcon />Add a stop</button>}
          <button type="button" className="round-tool" aria-label="Turn the trip around" title="Turn it around" disabled={!from && !to} onClick={() => set(to, asTown(from), extra, [...via].reverse())}><FlipIcon /></button>
        </p>
        {shell?.locationError && wantMe && <p className="hint warn" role="alert">Couldn&apos;t get your location. Check that it&apos;s allowed for this site, or type where you&apos;re starting from.</p>}</>}
        <div className="trip-spare">
          <label className="look-label" htmlFor="trip-extra">Time to spare</label>
          <output htmlFor="trip-extra">{minutes(extra)}</output>
          <input id="trip-extra" type="range" min={LEAST} max={MOST} step={STEP} value={extra} aria-valuetext={minutes(extra)}
            style={{ "--at": (extra - LEAST) / (MOST - LEAST) } as React.CSSProperties} onChange={(e) => set(from, to, Number(e.target.value))} />
        </div>
        {(!trip || editing || busy) && <p><button type="submit" className="button" disabled={!from || !to || busy}>{busy ? "Looking for good roads..." : "Find good roads"}</button></p>}
      </form>
      {error && (
        <p className="hint warn" role="alert">
          {SAY[error]} {trip && error !== "limit" && <button type="button" className="link" onClick={() => route(trip, picks)}>Try again</button>}
        </p>
      )}
      {trip && !busy && (
        <>
          <p className="trip-sum" role="status">
            {legs.length ? (
              <><b>+{minutes(way!.added)}</b> for {Math.round(good)} good miles <span className="fine">{minutes(way!.way.minutes)} in all, {Math.round(way!.way.miles)} mi</span></>
            ) : (
              <>The fastest way is {minutes(trip.fastest.minutes)}, {Math.round(trip.fastest.miles)} mi.</>
            )}
          </p>
          {trip.worth.length === 0 && (
            <p>{trip.onWay.length ? "No other good roads fit in that time." : "No good roads here fit in that time."}{extra < MOST && " Try more time."}</p>
          )}
          {order.length > 0 && (
            <ol className="route-stops" aria-busy={checking}>
              {order.map((d) => {
                const r = trip.near[d.i];
                const n = legs.findIndex((l) => l.i === d.i);
                const on = picks.includes(d.i);
                return (
                  <li key={r.road.id}>
                    <span className={n < 0 ? "route-num stop" : "route-num"} aria-hidden="true">{n < 0 ? "" : n + 1}</span>
                    <button type="button" className="route-name" onClick={() => shell?.selectRoad(r.road.id)}>
                      <b>{roadHeading(r.road).title}</b>
                      <span className="fine">{about(r)}</span>
                      <span className="trip-cost"><b>+{minutes(d.added)}</b> · scores {r.road.scores.overall}</span>
                    </button>
                    <button type="button" className="round-tool" aria-pressed={on} aria-label={on ? `Take ${r.road.name} out` : `Add ${r.road.name}`} title={on ? "Take it out" : "Add it"} onClick={() => toggle(d.i)}>
                      {on ? <CheckIcon /> : <PlusIcon size={18} />}
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          {legs.length > 1 && <p className="fine">Each road&apos;s time is for that road alone.</p>}
          {full && <p className="hint" role="status">{most ? `This trip holds ${most} ${most === 1 ? "road" : "roads"}. Take one out first.` : "Your own stops fill this trip."}</p>}
          {trip.onWay.length > 0 && (
            <>
              <h2>Already on your way</h2>
              <ul className="route-stops">
                {trip.onWay.map((r) => (
                  <li key={r.road.id} className="on-way">
                    <button type="button" className="route-name" onClick={() => shell?.selectRoad(r.road.id)}>
                      <b>{roadHeading(r.road).title}</b>
                      <span className="fine">{about(r)} · scores {r.road.scores.overall}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {way && to && (
            <><RouteGo about={`To ${to.label.split(",")[0]}, from wherever you are`}>
              <div className={checking ? "go-apps route-apps waiting" : "go-apps route-apps"}>
                {tripLinks(way.stops, trip.to).map((l) => <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a>)}
              </div>
              {way.stops.length > 0 && <p className="fine about-go">
                {legs.length
                  ? `${way.stops.length === 1 ? "One stop" : `${way.stops.length} stops`} on the way${trip.vias.length ? ", counting yours" : ""}. The ones on roads sit just past the turn, so your maps app takes them. In the car, tap Continue at each.`
                  : "In the car, tap Continue at each stop."}
              </p>}
              </RouteGo>
              <div className="route-acts">
                <button type="button" disabled={checking} onClick={share}><ShareIcon />Share this trip</button>
                {legs.length > 0 && <button type="button" onClick={addAll}><PlusIcon size={20} />Add to day route</button>}
              </div>
              {added && <p className="fine" role="status">{added}</p>}</>
          )}
        </>
      )}
      <p className="panel-note fine">
        The places you pick and the roads near them go to openrouteservice to work out the drive, and an address you look up goes to the US Census Bureau. Nothing is saved, and your exact spot is never sent{from?.me ? `: your location counts from ${from.me}, the nearest town` : ""}.
        Times are estimates without traffic. &copy; <a href="https://openrouteservice.org" target="_blank" rel="noopener noreferrer">openrouteservice</a> by HeiGIT, data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>.
      </p>
    </div>
  );
}
