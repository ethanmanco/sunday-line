"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DownIcon, UpIcon } from "@/components/ActionIcons";
import { getSupabase } from "@/lib/supabase";
import { linkedSpots, spotLabel, type Spot } from "@/lib/spots";
import { getRoute, MAX_STOPS, type RouteStop } from "@/lib/dayRoute";
import { spotStop, stretchKey } from "@/lib/spotPicks";
import {
  browserTimeZone, dropRoadFromStops, eventWhen, fitStops, fromZoneInput, hasPlace, inDrivingOrder, inputLabel, LAST_INPUT, MAX_EVENT_STOPS, moveStopDraft,
  RELEASE_PRESETS, REMINDER_PRESETS, routePayload, routeStops, shiftInput, STOP_PURPOSE_LABEL, stopDrafts, stopsPayload, toZoneInput, zoneName, type EventRoad, type EventStop, type GroupEvent, type StopDraft, type StopPurpose,
} from "@/lib/events";

/** Enter (or Search on a phone keyboard) in these boxes must not save the whole event. */
const noSubmit = (e: React.KeyboardEvent) => {
  if (e.key === "Enter") e.preventDefault();
};

/** Create or edit a group event: when, where (a spot), when the location is shared, and chat posts. */
export default function EventForm({ groupId, userId, event, currentSpotId, onSaved, onCancel }: {
  groupId: string;
  userId: string;
  event?: GroupEvent | null;
  currentSpotId?: string | null;
  onSaved: (id: string) => void;
  onCancel: () => void;
}) {
  // Every time in the form is on the event's own clock, like the event page shows it.
  const tz = event?.timezone ?? browserTimeZone();
  const eventId = event?.id ?? null;
  const [title, setTitle] = useState(event?.title ?? "");
  const [description, setDescription] = useState(event?.description ?? "");
  const [start, setStart] = useState(event ? toZoneInput(event.starts_at, tz) : "");
  const [end, setEnd] = useState(event?.ends_at ? toZoneInput(event.ends_at, tz) : "");
  // The start the other times were set against: moving the meet moves them along.
  const timesFrom = useRef(start);
  // Except the ones set by hand here: "end", or a stop's key.
  const setByHand = useRef(new Set<string>());
  const [timesNote, setTimesNote] = useState<string | null>(null);
  const [spotId, setSpotId] = useState<string>(currentSpotId ?? "");
  const [release, setRelease] = useState<number | null>(event ? event.location_release_minutes : null);
  const [customHours, setCustomHours] = useState("");
  const [announce, setAnnounce] = useState(event?.announce_on_create ?? true);
  const [reminder, setReminder] = useState<number | null>(event ? event.remind_before_minutes : 1440);
  const [dayOf, setDayOf] = useState(event?.remind_day_of ?? true);
  const [groupSpots, setGroupSpots] = useState<Spot[]>([]);
  const [mySpots, setMySpots] = useState<Spot[]>([]);
  const [publicSpots, setPublicSpots] = useState<Spot[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The roads the group will drive (11.87), and whether they changed.
  const [route, setRouteStops] = useState<RouteStop[]>([]);
  const [routeChanged, setRouteChanged] = useState(false);
  const [routeLoad, setRouteLoad] = useState<"loading" | "ready" | "failed">(eventId ? "loading" : "ready");
  const [dayRouteCount, setDayRouteCount] = useState(0);
  // Stops along the way: regroup points, a second meet spot, food, gas, the finish.
  const [stops, setStops] = useState<StopDraft[]>([]);
  const [stopsChanged, setStopsChanged] = useState(false);
  const [savedStopNames, setSavedStopNames] = useState<Record<number, string>>({});
  const [stopsNote, setStopsNote] = useState<string | null>(null);
  // What this form has already saved, so trying again after one part fails doesn't make a second event.
  const saved = useRef<{ id: string | null; spot: string }>({ id: eventId, spot: currentSpotId ?? "" });
  // A new event's ID is picked here, so one whose answer got lost on the way back is found again, not made twice.
  const newId = useRef<string | null>(null);

  useEffect(() => {
    setDayRouteCount(getRoute().length);
    const sb = getSupabase();
    if (!sb || !eventId) return;
    let live = true;
    Promise.all([
      sb.from("event_roads").select("*").eq("event_id", eventId),
      sb.from("event_stops").select("*").eq("event_id", eventId),
    ]).then(([r, s]) => {
      if (!live) return;
      if (r.error || s.error) return setRouteLoad("failed");
      const list = (s.data as EventStop[] | null) ?? [];
      setRouteStops(routeStops((r.data as EventRoad[] | null) ?? []));
      setStops(stopDrafts(list, tz));
      setSavedStopNames(Object.fromEntries(list.filter((x) => x.kind).map((x) => [x.position, x.name])));
      setRouteLoad("ready");
    });
    return () => {
      live = false;
    };
  }, [eventId, tz]);
  const changeStops = (list: StopDraft[]) => {
    setStops(list);
    setStopsChanged(true);
  };
  const editStop = (key: string, patch: Partial<StopDraft>) => changeStops(stops.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const changeRoute = (r: RouteStop[]) => {
    setRouteStops(r);
    setRouteChanged(true);
  };
  /** Swap in another route, or none, and say what that did to the stops. */
  const replaceRoute = (r: RouteStop[]) => {
    changeRoute(r);
    const fit = fitStops(stops, r.length);
    if (fit.moved || fit.dropped) changeStops(fit.stops);
    const n = (k: number) => `${k} ${k === 1 ? "stop" : "stops"}`;
    setStopsNote([
      fit.dropped ? `${n(fit.dropped)} at the end of a road came off with it.` : null,
      fit.moved ? `${n(fit.moved)} moved to the end of the new route.` : null,
    ].filter(Boolean).join(" ") || null);
  };
  const [openStop, setOpenStop] = useState<string | null>(null);
  // Moving a stop redraws it in its new place, which drops the keyboard's focus: put it back.
  const driveList = useRef<HTMLOListElement>(null);
  const movedStop = useRef<{ key: string; by: -1 | 1 } | null>(null);
  const [moveNote, setMoveNote] = useState("");
  useEffect(() => {
    const m = movedStop.current;
    if (!m) return;
    movedStop.current = null;
    const find = (by: number) => driveList.current?.querySelector<HTMLButtonElement>(`[data-move="${m.key}:${by}"]`);
    const to = [find(m.by), find(-m.by)].find((b) => b && !b.disabled);
    to?.focus({ preventScroll: true });
  }, [stops]);
  const moveStop = (x: StopDraft, by: -1 | 1) => {
    const next = moveStopDraft(stops, x.key, by, route.length);
    const at = next.find((d) => d.key === x.key)?.after_road ?? x.after_road;
    movedStop.current = { key: x.key, by };
    setMoveNote(`${STOP_PURPOSE_LABEL[x.purpose]}, now ${at === 0 ? "before the first road" : `after ${route[at - 1]?.name ?? "the last road"}`}.`);
    changeStops(next);
  };
  const ordered = inDrivingOrder(stops);
  // Saved roads that can go on the route (plan 72): the group's, then your own.
  const onRoute = new Set(route.map((r) => r.id));
  const roadsOf = (list: Spot[]) => list.filter((s) => s.kind === "road" && s.road_id && s.line && !onRoute.has(s.road_id));
  const groupRoads = roadsOf(groupSpots);
  const inGroupKeys = new Set(groupRoads.map(stretchKey));
  const myRoads = roadsOf(mySpots).filter((s) => !inGroupKeys.has(stretchKey(s)));
  const addSavedRoad = (id: string) => {
    const stop = [...groupRoads, ...myRoads].filter((s) => s.id === id).map(spotStop)[0];
    if (stop) changeRoute([...route, stop]);
  };
  const takeOffRoad = (k: number) => {
    changeRoute(route.filter((_, i) => i !== k - 1));
    if (stops.some((x) => x.after_road >= k)) changeStops(dropRoadFromStops(stops, k));
  };
  const addStop = (slot: number) => {
    const key = `n${Date.now()}`;
    const spot = slot > 0 ? null : (spotId || groupSpots[0]?.id || mySpots[0]?.id || null);
    // After everything already at this place in the drive.
    const at = stops.findIndex((x) => x.after_road > slot);
    const next = [...stops];
    next.splice(at < 0 ? next.length : at, 0, { key, spot_id: spot, after_road: slot, purpose: slot > 0 ? "regroup" : "meet", at: "", note: "" });
    changeStops(inDrivingOrder(next));
    setOpenStop(key);
  };

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    Promise.all([
      sb.from("spot_groups").select("status, spot:spots!inner(*)").eq("group_id", groupId).eq("status", "accepted"),
      sb.from("spots").select("*").eq("owner_id", userId).order("name"),
    ]).then(([g, m]) => {
      const inGroup = linkedSpots(g.data).sort((a, b) => a.name.localeCompare(b.name));
      const ids = new Set(inGroup.map((s) => s.id));
      setGroupSpots(inGroup);
      setMySpots(((m.data as Spot[] | null) ?? []).filter((s) => !ids.has(s.id)));
    });
  }, [groupId, userId]);

  // Public spots, searched by name.
  useEffect(() => {
    const sb = getSupabase();
    const term = q.replace(/[^\p{L}\p{N}\s'-]/gu, " ").trim();
    if (!sb || term.length < 2) {
      setPublicSpots([]);
      return;
    }
    const t = setTimeout(async () => {
      const { data } = await sb.from("spots").select("*").eq("public_status", "approved").ilike("name", `%${term}%`).limit(20);
      setPublicSpots((data as Spot[] | null) ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const isPreset = RELEASE_PRESETS.some(([, v]) => v === release);
  const custom = !isPreset;
  const releaseLabel = useMemo(() => {
    if (!start || release === null) return null;
    const at = fromZoneInput(start, tz).getTime() - release * 60000;
    return Number.isNaN(at) ? null : eventWhen(new Date(at).toISOString(), tz);
  }, [start, release, tz]);

  /** The end and the stops' times, moved along if the start has moved. */
  function alongWithStart() {
    const from = timesFrom.current;
    if (!start || !from || from === start) return { end, stops };
    const own = setByHand.current;
    return {
      end: end && !own.has("end") ? shiftInput(end, from, start) : end,
      stops: stops.map((x) => (x.at && !own.has(x.key) ? { ...x, at: shiftInput(x.at, from, start) } : x)),
    };
  }
  function settleTimes() {
    const t = alongWithStart();
    if (start) timesFrom.current = start;
    const stopsMoved = t.stops.some((x, i) => x.at !== stops[i].at);
    if (t.end !== end) setEnd(t.end);
    if (stopsMoved) changeStops(t.stops);
    if (t.end !== end || stopsMoved) {
      setTimesNote(`${[t.end !== end ? `The end (now ${inputLabel(t.end)})` : null, stopsMoved ? "the stop times" : null]
        .filter(Boolean).join(" and ").replace(/^t/, "T")} moved with the start.`);
    }
    return t;
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb) return;
    setError(null);
    if (!start) return setError("Pick a start date and time.");
    const startsAt = fromZoneInput(start, tz);
    if (Number.isNaN(startsAt.getTime())) return setError("Pick a start date and time.");
    const { end: endInput, stops: stopList } = settleTimes();
    const timesMoved = stopList.some((x, i) => x.at !== stops[i].at);
    if (!event && startsAt.getTime() < Date.now()) return setError("The start time has already passed.");
    if (endInput && Number.isNaN(fromZoneInput(endInput, tz).getTime())) return setError("Check the end date and time.");
    if (endInput && fromZoneInput(endInput, tz) <= startsAt) return setError("The end has to be after the start.");
    if (custom && (release === null || release < 0 || release > 20160)) return setError("Custom release is 0 to 336 hours before.");
    if (stopList.some((x) => !hasPlace(x) && (x.after_road < 1 || x.after_road > route.length))) {
      return setError("A stop before the first road needs a spot. Open it and pick one.");
    }
    const odd = stopList.find((x) => x.at && Number.isNaN(fromZoneInput(x.at, tz).getTime()));
    if (odd) return setError(`Check the time of ${STOP_PURPOSE_LABEL[odd.purpose]} (${placeName(odd)}).`);
    const early = stopList.find((x) => x.at && fromZoneInput(x.at, tz) < startsAt);
    if (early) return setError(`${STOP_PURPOSE_LABEL[early.purpose]} (${placeName(early)}) is set for before the start. Change its time.`);
    const row = {
      title: title.trim(),
      description: description.trim() || null,
      starts_at: startsAt.toISOString(),
      ends_at: endInput ? fromZoneInput(endInput, tz).toISOString() : null,
      timezone: tz,
      location_release_minutes: release,
      announce_on_create: announce,
      remind_before_minutes: reminder,
      remind_day_of: dayOf,
    };
    setBusy(true);
    let fresh = false; // Made just now, with everything above in it.
    if (!saved.current.id) {
      newId.current ??= crypto.randomUUID();
      const { error } = await sb.from("events").insert({ ...row, id: newId.current, group_id: groupId });
      // "Already there": the last try did get through, so this one is an edit.
      if (error && error.code !== "23505") {
        setBusy(false);
        return setError("Couldn't create the event. Titles are 3 to 80 characters.");
      }
      if (!error) fresh = true;
      saved.current.id = newId.current;
    }
    const id = saved.current.id;
    if (!fresh) {
      const { error } = await sb.from("events").update(row).eq("id", id);
      if (error) {
        setBusy(false);
        return setError("Couldn't save. Titles are 3 to 80 characters.");
      }
    }
    if (spotId !== saved.current.spot) {
      const { error } = await sb.rpc("set_event_location", { p_event: id, p_spot: spotId || null });
      if (error) {
        setBusy(false);
        return setError("Saved, but the location couldn't be set. Pick another spot.");
      }
      saved.current.spot = spotId;
    }
    if (routeChanged) {
      const { error } = await sb.rpc("set_event_route", { p_event: id, p_roads: routePayload(route) });
      if (error) {
        setBusy(false);
        return setError("Saved, but the route couldn't be set. Try again.");
      }
    }
    if (stopsChanged || timesMoved || (routeChanged && stopList.length > 0)) {
      const { error } = await sb.rpc("set_event_stops", { p_event: id, p_stops: stopsPayload(stopList, route.length, tz) });
      if (error) {
        setBusy(false);
        return setError("Saved, but the stops couldn't be set. Check each stop's place.");
      }
    }
    setBusy(false);
    onSaved(id);
  }

  const option = (s: Spot) => <option key={s.id} value={s.id}>{s.name} ({spotLabel(s)})</option>;
  const allSpots = [...groupSpots, ...mySpots, ...publicSpots];
  const placeName = (x: StopDraft) => x.spot_id
    ? allSpots.find((p) => p.id === x.spot_id)?.name ?? (x.kept ? savedStopNames[x.kept] : null) ?? "A spot"
    : x.kept ? savedStopNames[x.kept] ?? "The place picked before" : x.after_road > 0 ? `End of ${route[x.after_road - 1]?.name ?? "the road before"}` : "Pick a spot";

  return (
    <form onSubmit={save} className="form spot-editor event-form">
      <h3>{event ? "Edit event" : "New event"}</h3>
      <label>
        <span>Title</span>
        <input required minLength={3} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Sunday morning loop" />
      </label>
      <div className="row two">
        <label>
          <span>Starts</span>
          <input type="datetime-local" required max={LAST_INPUT} value={start} onChange={(e) => setStart(e.target.value)} onBlur={settleTimes} />
        </label>
        <label>
          <span>Ends (optional)</span>
          <input type="datetime-local" max={LAST_INPUT} value={end} onChange={(e) => { setByHand.current.add("end"); setEnd(e.target.value); }} />
        </label>
      </div>
      {timesNote && <p className="fine" role="status">{timesNote}</p>}
      {tz !== browserTimeZone() && <p className="fine">Times here are {zoneName(tz)}, the event&apos;s clock, not your device&apos;s.</p>}
      <label>
        <span>Details (optional)</span>
        <textarea maxLength={2000} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Route, pace, what to bring" />
      </label>

      <fieldset>
        <legend>Location</legend>
        <select value={spotId} onChange={(e) => setSpotId(e.target.value)} aria-label="Location spot">
          <option value="">No location yet</option>
          {groupSpots.length > 0 && <optgroup label="This group's spots">{groupSpots.map(option)}</optgroup>}
          {mySpots.length > 0 && <optgroup label="Your spots">{mySpots.map(option)}</optgroup>}
          {publicSpots.length > 0 && <optgroup label="Public spots">{publicSpots.map(option)}</optgroup>}
        </select>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={noSubmit} enterKeyHint="done" placeholder="Search public spots by name" aria-label="Search public spots" />
        <span className="fine">Add new places on the group&apos;s Spots tab or in your spots first.</span>
      </fieldset>

      <fieldset>
        <legend>Route and stops (optional)</legend>
        <span className="fine">
          The roads you&apos;ll drive, in order, and where to stop between them: a regroup, a second meet spot for people
          joining later, food, gas, or the finish. Add roads saved in the group or in your spots, or start from your day route.
        </span>
        {routeLoad === "ready" && <div className="row">
          {dayRouteCount > 0 && (
            <button type="button" className="link" onClick={() => replaceRoute(getRoute())}>
              {route.length ? "Replace the roads with" : "Use"} my day route ({dayRouteCount} {dayRouteCount === 1 ? "road" : "roads"})
            </button>
          )}
          {route.length > 0 && <button type="button" className="link danger" onClick={() => replaceRoute([])}>Clear the roads</button>}
        </div>}
        {routeLoad === "ready" && route.length < MAX_STOPS && groupRoads.length + myRoads.length > 0 && (
          <select value="" onChange={(e) => addSavedRoad(e.target.value)} aria-label="Add a saved road to the route">
            <option value="">+ Add a saved road</option>
            {groupRoads.length > 0 && <optgroup label="This group's roads">{groupRoads.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>}
            {myRoads.length > 0 && <optgroup label="Your saved roads">{myRoads.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>}
          </select>
        )}
        {stopsNote && <p className="fine" role="status">{stopsNote}</p>}
        {routeLoad === "loading" && <p className="fine">Loading the route...</p>}
        {routeLoad === "failed" && <p className="hint warn" role="alert">Couldn&apos;t load the route and stops. They stay as they are; close this and try again to change them.</p>}
        <span className="visually-hidden" role="status">{moveNote}</span>
        {routeLoad === "ready" && <ol className="drive-edit" ref={driveList}>
          {Array.from({ length: route.length + 1 }, (_, slot) => [
              slot > 0 && (
                <li key={`road-${slot}`} className="drive-road">
                  <span className="route-num" aria-hidden="true">{slot}</span>
                  <span className="drive-name">{route[slot - 1].name}</span>
                  <button type="button" className="link danger" aria-label={`Take ${route[slot - 1].name} off the route`}
                    onClick={() => takeOffRoad(slot)}>Remove</button>
                </li>
              ),
              ...ordered.filter((x) => x.after_road === slot).map((x) => {
                const n = ordered.indexOf(x);
                const sameBefore = ordered[n - 1]?.after_road === x.after_road;
                const sameAfter = ordered[n + 1]?.after_road === x.after_road;
                const first = !sameBefore && x.after_road <= (hasPlace(x) ? 0 : 1);
                const last = !sameAfter && x.after_road >= route.length;
                const label = `${STOP_PURPOSE_LABEL[x.purpose]} (${placeName(x)})`;
                return (
                  <li key={x.key} className="drive-stop">
                    <div className="drive-stop-head">
                      <span className="route-num stop" aria-hidden="true">&bull;</span>
                      <button type="button" className="drive-name link" aria-expanded={openStop === x.key}
                        onClick={() => setOpenStop(openStop === x.key ? null : x.key)}>
                        <b>{STOP_PURPOSE_LABEL[x.purpose]}{x.at ? `, ${inputLabel(x.at)}` : ""}</b>
                        <span className="fine">{placeName(x)}</span>
                      </button>
                      <button type="button" className="icon-btn" aria-label={`Move ${label} up`} data-move={`${x.key}:-1`}
                        disabled={first} onClick={() => moveStop(x, -1)}><UpIcon /></button>
                      <button type="button" className="icon-btn" aria-label={`Move ${label} down`} data-move={`${x.key}:1`}
                        disabled={last} onClick={() => moveStop(x, 1)}><DownIcon /></button>
                    </div>
                    {openStop === x.key && (
                      <div className="event-stop-edit">
                        <div className="row two">
                          <label>
                            <span>Kind of stop</span>
                            <select value={x.purpose} onChange={(e) => editStop(x.key, { purpose: e.target.value as StopPurpose })}>
                              {(Object.keys(STOP_PURPOSE_LABEL) as StopPurpose[]).map((k) => <option key={k} value={k}>{STOP_PURPOSE_LABEL[k]}</option>)}
                            </select>
                          </label>
                          <label>
                            <span>When (optional)</span>
                            <input type="datetime-local" max={LAST_INPUT} value={x.at}
                              onChange={(e) => { setByHand.current.add(x.key); editStop(x.key, { at: e.target.value }); }} />
                          </label>
                        </div>
                        <label>
                          <span>Where</span>
                          <select value={x.spot_id ?? (x.kept ? "kept" : "end")}
                            onChange={(e) => editStop(x.key, { spot_id: e.target.value === "end" ? null : e.target.value, kept: null })}>
                            {x.after_road > 0 && <option value="end">The end of {route[x.after_road - 1]?.name ?? "the road before"}</option>}
                            {x.after_road === 0 && !hasPlace(x) && <option value="end" disabled>Pick a spot</option>}
                            {x.kept && !x.spot_id && <option value="kept">{placeName(x)}</option>}
                            {x.spot_id && !allSpots.some((p) => p.id === x.spot_id) && <option value={x.spot_id}>{placeName(x)}</option>}
                            {groupSpots.length > 0 && <optgroup label="This group's spots">{groupSpots.map(option)}</optgroup>}
                            {mySpots.length > 0 && <optgroup label="Your spots">{mySpots.map(option)}</optgroup>}
                            {publicSpots.length > 0 && <optgroup label="Public spots">{publicSpots.map(option)}</optgroup>}
                          </select>
                        </label>
                        <label>
                          <span>Note (optional)</span>
                          <input maxLength={200} value={x.note} onChange={(e) => editStop(x.key, { note: e.target.value })} onKeyDown={noSubmit} enterKeyHint="done" placeholder="Wait here for everyone" />
                        </label>
                        <div className="row">
                          <button type="button" className="button ghost small" onClick={() => setOpenStop(null)}>Done</button>
                          <button type="button" className="link danger" onClick={() => { changeStops(stops.filter((y) => y.key !== x.key)); setOpenStop(null); }}>
                            Remove this stop
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              }),
              stops.length < MAX_EVENT_STOPS && (slot > 0 || allSpots.length > 0) && (
                <li key={`add-${slot}`} className="drive-add">
                  <button type="button" className="link" onClick={() => addStop(slot)}>
                    + Add a stop {slot === 0 ? (route.length ? "before the first road" : "") : `after ${route[slot - 1].name}`}
                  </button>
                </li>
              ),
          ].filter(Boolean)).flat()}
        </ol>}
        <span className="fine">Stops can be the end of a road on the route, or a spot (search public spots under Location). Members see the route and stops when they see the location.</span>
      </fieldset>

      <fieldset>
        <legend>Share the location with members</legend>
        <div className="seg">
          {RELEASE_PRESETS.map(([label, v]) => (
            <button key={label} type="button" aria-pressed={release === v} onClick={() => { setRelease(v); setCustomHours(""); }}>{label}</button>
          ))}
          <button type="button" aria-pressed={custom} onClick={() => { setRelease(Number(customHours || 6) * 60); setCustomHours(customHours || "6"); }}>Custom</button>
        </div>
        {custom && (
          <label className="inline">
            <input type="number" min={0} max={336} value={customHours}
              onChange={(e) => { setCustomHours(e.target.value); setRelease(e.target.value === "" ? null : Math.round(Number(e.target.value) * 60)); }} />
            <span>hours before the start</span>
          </label>
        )}
        <span className="fine">
          {release === null ? "Members see the location as soon as you save." : releaseLabel ? `Members see it ${releaseLabel}. Until then only event managers do.` : "Pick a start time to see when."}
        </span>
      </fieldset>

      <fieldset>
        <legend>Posts in the group chat</legend>
        <label className="check">
          <input type="checkbox" checked={announce} onChange={(e) => setAnnounce(e.target.checked)} />
          <span>When the event is created{event ? " (and if it's canceled or the time changes)" : ""}</span>
        </label>
        <div className="seg">
          {REMINDER_PRESETS.map(([label, v]) => (
            <button key={label} type="button" aria-pressed={reminder === v} onClick={() => setReminder(v)}>{label}</button>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={dayOf} onChange={(e) => setDayOf(e.target.checked)} />
          <span>The day of (8 AM, or an hour before an early start)</span>
        </label>
        <span className="fine">When the location is shared later, a post says it&apos;s out without naming the place.</span>
      </fieldset>

      <div className="row">
        <button type="submit" className="button" disabled={busy}>{busy ? "Saving..." : event ? "Save event" : "Create event"}</button>
        <button type="button" className="button ghost" onClick={() => (!event && saved.current.id ? onSaved(saved.current.id) : onCancel())}>Cancel</button>
      </div>
      {error && <p className="hint warn" role="alert">{error}</p>}
    </form>
  );
}
