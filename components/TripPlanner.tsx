"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckIcon, FlipIcon, PlusIcon } from "@/components/ActionIcons";
import PlacePick, { type PickedPlace } from "@/components/PlacePick";
import { TRIPS_ON } from "@/lib/config";
import { getRoute, MAX_STOPS, routeOnMap, setRoute } from "@/lib/dayRoute";
import { useMapShell, type LL } from "@/lib/mapShell";
import { loadPlaces, type Places } from "@/lib/places";
import { asStop, drive, planTrip, TripFailed, type Drive, type Trip, type TripError } from "@/lib/planTrip";
import { roadHeading } from "@/lib/nicknames";
import { haversineMi } from "@/lib/roads";
import { PUBLIC_COLOR } from "@/lib/spots";
import { MAX_PICKS, minutes, tripLinks, type TripRoad } from "@/lib/trip";
import { useOpenTappedRoad } from "@/lib/useOpenTappedRoad";
import { usePageOnMap } from "@/lib/usePageOnMap";

const EXTRA = [15, 30, 60];

const SAY: Record<TripError, string> = {
  far: "That's too far for this. Try places within 500 miles of each other.",
  off: "This isn't switched on yet.",
  busy: "A lot of trips are being planned right now. Try again in a minute.",
  limit: "Today's free trip planning is used up. It starts again tomorrow.",
  "no-way": "Couldn't find a way to drive between those two.",
  failed: "Couldn't work out that trip. Check your connection and try again.",
};

/** The trip on the page, kept while the app is open so a road's page can come back to it. Never saved. */
interface Kept {
  from: PickedPlace | null;
  to: PickedPlace | null;
  extra: number;
  trip: Trip | null;
  picks: number[];
  drive: Drive | null;
}
let kept: Kept | null = null;

/** The town nearest a point. Your own spot never leaves the device: the trip starts from the town (plan 121). */
function nearestTown(d: Places, at: LL): PickedPlace {
  let best = d.places[0];
  let far = Infinity;
  for (const p of d.places) {
    // Rough first: a real distance for every town in the country isn't needed.
    if (Math.abs(p[3] - at[1]) > 1.5 || Math.abs(p[2] - at[0]) > 2) continue;
    const mi = haversineMi(at, [p[2], p[3]]);
    if (mi < far) [far, best] = [mi, p];
  }
  return { label: `${best[0]}, ${best[1]}`, point: [best[2], best[3]] };
}

/**
 * Good roads along the way (plan 121): two towns and the time to spare, and the
 * roads between them worth the detour, with what each one adds.
 */
export default function TripPlanner() {
  const map = useMapShell();
  const [from, setFrom] = useState<PickedPlace | null>(kept?.from ?? null);
  // A town just searched for on the map is likely where you're going.
  const [to, setTo] = useState<PickedPlace | null>(() => kept?.to ?? (map?.placeName && !map.usingMyLocation ? { label: map.placeName, point: map.origin } : null));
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

  useEffect(() => {
    kept = { from, to, extra, trip, picks, drive: way };
  }, [from, to, extra, trip, picks, way]);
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
    if (!kept?.trip) setSheet?.("full");
  }, [setSheet]);
  useOpenTappedRoad(shown?.map((s) => s.id) ?? []);
  const setBackTo = shell?.setBackTo;
  useEffect(() => {
    if (setBackTo && shown?.length) setBackTo({ href: "/trip", title: "Along the way", ids: shown.map((s) => s.id) });
  }, [shown, setBackTo]);

  /** Route the picked roads. The list and the map keep the last drive until the new one is in. */
  const route = useCallback(async (t: Trip, list: number[]) => {
    work.current?.abort();
    const mine = (work.current = new AbortController());
    setChecking(true);
    setError(null);
    try {
      const d = await drive(t, list, mine.signal);
      if (!mine.signal.aborted) setWay(d);
    } catch (e) {
      if (!mine.signal.aborted) {
        setWay(null);
        setError(e instanceof TripFailed ? e.why : "failed");
      }
    } finally {
      if (!mine.signal.aborted) setChecking(false);
    }
  }, []);

  const plan = useCallback(async (a: PickedPlace, b: PickedPlace, spare: number) => {
    work.current?.abort();
    const mine = (work.current = new AbortController());
    setBusy(true);
    setChecking(false);
    setError(null);
    setAdded("");
    try {
      const t = await planTrip(a.point, b.point, spare, mine.signal);
      if (mine.signal.aborted) return;
      setTrip(t);
      setEditing(false);
      setPicks(t.mix);
      setWay(null);
      setBusy(false);
      await route(t, t.mix);
    } catch (e) {
      if (mine.signal.aborted) return;
      setTrip(null);
      setWay(null);
      setError(e instanceof TripFailed ? e.why : "failed");
    } finally {
      if (work.current === mine) setBusy(false);
    }
  }, [route]);

  function set(a: PickedPlace | null, b: PickedPlace | null, spare = extra) {
    setFrom(a);
    setTo(b);
    setExtra(spare);
    // A new start or end is a new trip: the old one's roads go. It's worked out on a tap.
    if (a?.label !== from?.label || b?.label !== to?.label) {
      work.current?.abort();
      setTrip(null);
      setWay(null);
      setBusy(false);
      setError(null);
    } else if (trip && a && b && spare !== extra) plan(a, b, spare);
  }

  // Start near you, once your place on the map is known.
  const [wantMe, setWantMe] = useState(false);
  const mine = shell?.usingMyLocation ? shell.origin : null;
  const known = mine?.join();
  useEffect(() => {
    if (!mine || (from && !wantMe)) return;
    let live = true;
    loadPlaces().then((d) => {
      if (!live) return;
      setWantMe(false);
      set(nearestTown(d, mine), to);
    }).catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known, wantMe]);

  function toggle(i: number) {
    if (!trip) return;
    const next = picks.includes(i) ? picks.filter((x) => x !== i) : [...picks, i];
    setFull(next.length > MAX_PICKS);
    if (next.length > MAX_PICKS) return;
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

  if (!TRIPS_ON) return <div className="page narrow"><h1>Good roads along the way</h1><p>{SAY.off}</p></div>;

  const about = (r: TripRoad) => [roadHeading(r.road).also, `${r.miles.toFixed(1)}\u00a0mi`, r.road.near && `near ${r.road.near.split(";")[0]}`, r.road.state].filter(Boolean).join(" · ");
  const good = legs.reduce((t, l) => t + (trip?.near[l.i].miles ?? 0), 0);
  // Picked first, in the order they're driven.
  const order = trip ? [...legs.map((l) => trip.worth.find((d) => d.i === l.i)!), ...trip.worth.filter((d) => !legs.some((l) => l.i === d.i))] : [];

  return (
    <div className="page narrow day-route trip">
      <h1>Good roads along the way</h1>
      {trip && !editing && from && to ? (
        <p className="trip-from">
          <span>{from.label} to {to.label}</span>
          <button type="button" className="link" onClick={() => setEditing(true)}>Change</button>
        </p>
      ) : <p>Going somewhere? Find the roads worth a detour.</p>}
      <form onSubmit={(e) => { e.preventDefault(); if (from && to) plan(from, to, extra); }}>
        {(!trip || editing) && <><div className="trip-ends">
          <PlacePick label="From" value={from} onPick={(p) => set(p, to)} />
          <PlacePick label="To" value={to} onPick={(p) => set(from, p)} />
          <button type="button" className="round-tool" aria-label="Swap the start and the end" title="Swap" disabled={!from && !to} onClick={() => set(to, from)}><FlipIcon /></button>
        </div>
        {shell && (
          <button type="button" className="link" onClick={() => { setWantMe(true); if (!mine) shell.locateMe(); }}>
            {shell.locating && wantMe ? "Finding you..." : "Start near me"}
          </button>
        )}
        {shell?.locationError && wantMe && <p className="hint warn" role="alert">{shell.locationError}</p>}</>}
        <p className="look-label" id="trip-extra">Time to spare</p>
        <div className="seg" role="group" aria-labelledby="trip-extra">
          {EXTRA.map((m) => <button key={m} type="button" aria-pressed={extra === m} onClick={() => set(from, to, m)}>{m === 60 ? "1 hour" : `${m} min`}</button>)}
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
            <p>{trip.onWay.length ? "Nothing else is worth the detour in that time." : "No roads here are worth a detour in that time."}{extra < 60 && " Try more time."}</p>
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
          {full && <p className="hint" role="status">A trip holds {MAX_PICKS} roads. Take one out first.</p>}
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
            <section className="go" aria-label="Directions">
              <h2>Directions</h2>
              <div className={checking ? "go-apps route-apps waiting" : "go-apps route-apps"}>
                {tripLinks(way.stops, to.point).map((l) => <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer">{l.label}<span className="fine">To {to.label.split(",")[0]}</span></a>)}
              </div>
              <p className="fine">
                Starts from wherever you are.{way.stops.length > 0 && ` ${way.stops.length === 1 ? "One stop" : `${way.stops.length} stops`} on the way, just past the turn onto a road so your maps app takes it. In the car, tap Continue at each.`}
              </p>
              {legs.length > 0 && <button type="button" className="link" onClick={addAll}>Add these to your day route</button>}
              {added && <p className="fine" role="status">{added}</p>}
            </section>
          )}
        </>
      )}
      <p className="panel-note fine">
        The two places and the roads near them go to openrouteservice to work out the drive. Nothing is saved, and your exact spot is never sent.
        Times are estimates without traffic. &copy; <a href="https://openrouteservice.org" target="_blank" rel="noopener noreferrer">openrouteservice</a> by HeiGIT, data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>.
      </p>
    </div>
  );
}
