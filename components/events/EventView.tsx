"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import PersonRow from "@/components/profile/PersonRow";
import EventForm from "./EventForm";
import { can, myMembership, type Membership } from "@/lib/groups";
import { directionsLinks } from "@/lib/roads";
import { getSupabase, PROFILE_COLUMNS, rememberReturn, type Group, type Profile } from "@/lib/supabase";
import { spotLabel, type Spot } from "@/lib/spots";
import { usePageOnMap } from "@/lib/usePageOnMap";
import { appleParts, googleParts, routeMiles, routeOnMap, setRoute, getRoute } from "@/lib/dayRoute";
import {
  eventWhen, minutesText, releaseAt, routeStops, routeTimeline, RSVP_LABEL, STOP_PURPOSE_LABEL, stopTime,
  type EventLocation, type EventRoad, type EventStop, type GroupEvent, type RsvpStatus,
} from "@/lib/events";
import { useAction } from "@/lib/useAction";
import { useOnReturn } from "@/lib/useOnReturn";
import { useOpenTappedRoad } from "@/lib/useOpenTappedRoad";

/** A place on the meet's map, in the shape the map takes. */
function placeOnMap(id: string, p: { kind: Spot["kind"] | null; name: string; notes: string | null; category: Spot["category"]; lat: number; lng: number; line: string | null }): Spot {
  return {
    id, owner_id: "", kind: p.kind ?? "point", name: p.name, description: p.notes, category: p.category,
    lat: p.lat, lng: p.lng, road_id: null, road_region: null, start_frac: null, end_frac: null, line: p.line,
    show_on_profile: false, public_status: "none", public_note: null,
    submitted_at: null, reviewed_at: null, created_at: "",
  };
}

interface Rsvp {
  user_id: string;
  status: RsvpStatus;
  person: Profile | null;
}

export default function EventView({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { ready, user } = useAuth();
  const [event, setEvent] = useState<GroupEvent | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [group, setGroup] = useState<Group | null>(null);
  const [me, setMe] = useState<Membership | null>(null);
  const [location, setLocation] = useState<EventLocation | null>(null);
  const [rsvps, setRsvps] = useState<Rsvp[]>([]);
  const [roads, setRoads] = useState<EventRoad[]>([]);
  const [eventStops, setEventStops] = useState<EventStop[]>([]);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const { busy, error, run } = useAction();
  const stops = routeStops(roads);
  const stopSpots = eventStops.map((x) => placeOnMap(`event-stop-${x.position}`, {
    kind: x.kind === "road" ? "point" : x.kind, name: `${STOP_PURPOSE_LABEL[x.purpose]}: ${x.name}`, notes: x.note,
    category: x.category, lat: x.lat, lng: x.lng, line: null,
  }));
  const shell = usePageOnMap(
    event?.title ?? null,
    event && location
      ? [...routeOnMap(stops), ...stopSpots, placeOnMap(`event-${event.id}`, { ...location })]
      : event ? [...routeOnMap(stops), ...stopSpots] : null,
  );

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !/^[0-9a-f-]{36}$/.test(eventId)) {
      setMissing(true);
      return;
    }
    if (!user) return; // The page asks to sign in.
    const { data, error } = await sb.from("events").select("*").eq("id", eventId).maybeSingle();
    // No answer isn't "no such event": what's on the page stays.
    setFailed(!!error);
    if (error) return;
    if (!data) {
      setMissing(true);
      return;
    }
    const ev = data as GroupEvent;
    setMissing(false);
    setEvent(ev);
    const [g, m, l, r, rd, st] = await Promise.all([
      sb.from("groups").select("*").eq("id", ev.group_id).single(),
      myMembership(sb, ev.group_id, user.id),
      sb.from("event_locations").select("*").eq("event_id", ev.id).maybeSingle(),
      sb.from("event_rsvps").select(`user_id, status, person:profiles!event_rsvps_user_id_fkey(${PROFILE_COLUMNS})`).eq("event_id", ev.id),
      sb.from("event_roads").select("*").eq("event_id", ev.id).order("position"),
      sb.from("event_stops").select("*").eq("event_id", ev.id).order("position"),
    ]);
    setRoads((rd.data as EventRoad[] | null) ?? []);
    setEventStops((st.data as EventStop[] | null) ?? []);
    setGroup((g.data as Group | null) ?? null);
    setMe(m);
    setLocation((l.data as EventLocation | null) ?? null);
    setRsvps((r.data as unknown as Rsvp[]) ?? []);
  }, [eventId, user]);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  // Back from another app: the location may be out, or the plan changed. Not in the middle of an edit.
  useOnReturn(load, ready && !!user && !editing);

  useOpenTappedRoad(roads.map((r) => r.road_id));

  // Check again when the location is due, so it appears without a reload.
  useEffect(() => {
    if (!event || location) return;
    const at = releaseAt(event);
    if (!at) return;
    const wait = at.getTime() - Date.now();
    if (wait < 0 || wait > 6 * 3600000) return;
    const t = setTimeout(load, wait + 2000);
    return () => clearTimeout(t);
  }, [event, location, load]);

  if (!ready) return <div className="page narrow"><p>Loading...</p></div>;
  if (!user) {
    return (
      <div className="page narrow">
        <h1>Event</h1>
        <p><Link href="/signin" onClick={() => rememberReturn(`/e/${eventId}`)}>Sign in</Link> to see this event. Events are for group members.</p>
      </div>
    );
  }
  if (missing) {
    return <div className="page narrow"><h1>Event not found</h1><p>It may be in a group you&apos;re not in, or it was deleted. <Link href="/groups">Your groups</Link></p></div>;
  }
  if (!event || !group) {
    return (
      <div className="page narrow">
        {failed ? (
          <p role="alert">Couldn&apos;t load this event. Check your connection. <button type="button" className="link" onClick={load}>Try again</button></p>
        ) : <p>Loading...</p>}
      </div>
    );
  }

  const ev = event;
  const manager = can(me, "events");
  const sb = getSupabase()!;
  const my = rsvps.find((r) => r.user_id === user.id)?.status ?? null;
  const release = releaseAt(ev);
  const past = new Date(ev.starts_at).getTime() < Date.now() - 6 * 3600000;

  async function rsvp(status: RsvpStatus) {
    const mine = sb.from("event_rsvps");
    await run(async () => (
      my === status ? await mine.delete().eq("event_id", ev.id).eq("user_id", user!.id)
        : my ? await mine.update({ status }).eq("event_id", ev.id).eq("user_id", user!.id)
          : await mine.insert({ event_id: ev.id, status })
    ), "Couldn't save your answer. Try again.");
    load();
  }

  async function cancel() {
    if (!window.confirm(`Cancel ${ev.title}?${ev.announce_on_create ? " The group chat gets a post." : ""}`)) return;
    if (await run(() => sb.from("events").update({ status: "cancelled" }).eq("id", ev.id), "Couldn't cancel it. Try again.")) load();
  }

  async function putBack() {
    if (await run(() => sb.from("events").update({ status: "scheduled" }).eq("id", ev.id), "Couldn't put it back on. Try again.")) load();
  }

  async function remove() {
    if (!window.confirm(`Delete ${ev.title} for everyone? This can't be undone.`)) return;
    if (await run(() => sb.from("events").delete().eq("id", ev.id), "Couldn't delete it. Try again.")) router.replace(`/g/${group!.short_id}`);
  }

  if (editing) {
    return (
      <div className="page narrow">
        <EventForm
          groupId={ev.group_id}
          userId={user.id}
          event={ev}
          currentSpotId={location?.spot_id ?? null}
          onSaved={() => { setEditing(false); load(); }}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  const byStatus = (s: RsvpStatus) => rsvps.filter((r) => r.status === s && r.person);
  const locationHidden = !location && release && release.getTime() > Date.now();

  return (
    <div className="page narrow event-page">
      <p className="fine"><Link href={`/g/${group.short_id}`}>{group.name}</Link></p>
      <h1>{ev.title}</h1>
      {ev.status === "cancelled" && <p className="hint warn">This event was canceled.</p>}
      <p className="event-when">
        <b>{eventWhen(ev.starts_at, ev.timezone, true)}</b>
        {ev.ends_at && <> to {eventWhen(ev.ends_at, ev.timezone)}</>}
      </p>
      {ev.description && <p className="bio">{ev.description}</p>}

      <section aria-labelledby="where">
        <h2 id="where">Where</h2>
        {location ? (
          <>
            <p>
              <b>{location.name}</b> <span className="fine">{spotLabel({ kind: location.kind, category: location.category })}</span>
            </p>
            {location.notes && <p className="fine">{location.notes}</p>}
            <p><button type="button" className="chip" onClick={() => shell?.focusSpot(`event-${ev.id}`)}>Show on map</button></p>
            <p className="fine">
              {location.kind === "road" ? "Directions to the start: " : "Directions: "}
              {directionsLinks([location.lng, location.lat]).map((l, i) => (
                <span key={l.label}>{i > 0 && " · "}<a href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a></span>
              ))}
            </p>
            {manager && release && release.getTime() > Date.now() && (
              <p className="fine">Members see this {eventWhen(release.toISOString(), ev.timezone)}. You see it now because you manage events.</p>
            )}
          </>
        ) : locationHidden ? (
          <p className="panel-note">
            The location is shared {minutesText(ev.location_release_minutes!)} before the start:{" "}
            <b>{eventWhen(release!.toISOString(), ev.timezone)}</b>.
          </p>
        ) : (
          <p className="fine">No location yet.</p>
        )}
      </section>

      {(stops.length > 0 || eventStops.length > 0) && (
        <section aria-labelledby="route" className="day-route">
          <h2 id="route">Route</h2>
          {stops.length > 0 && (
            <p className="fine">
              {stops.length} {stops.length === 1 ? "road" : "roads"}, {Math.round(routeMiles(stops).roads)} mi on them
              {eventStops.length > 0 ? `, ${eventStops.length} ${eventStops.length === 1 ? "stop" : "stops"}` : ""}. Plan it before you go.
            </p>
          )}
          <ol className="route-stops">
            {routeTimeline(stops, eventStops).map((item) => item.type === "road" ? (
              <li key={item.road.id}>
                <span className="route-num" aria-hidden="true">{item.index + 1}</span>
                <Link href={`/road/${item.road.id}`} className="route-name"><b>{item.road.name}</b><span className="fine">{item.road.miles.toFixed(1)} mi</span></Link>
                <span />
              </li>
            ) : (
              <li key={`stop-${item.stop.position}`} className="route-stop-point">
                <span className="route-num stop" aria-hidden="true">&bull;</span>
                <div className="route-name">
                  <b>{STOP_PURPOSE_LABEL[item.stop.purpose]}{item.stop.at ? `, ${stopTime(item.stop.at, ev.timezone, ev.starts_at)}` : ""}</b>
                  <span className="fine">{item.stop.name}</span>
                  {item.stop.note && <span className="fine">{item.stop.note}</span>}
                  <span className="fine">
                    <button type="button" className="link" onClick={() => shell?.focusSpot(`event-stop-${item.stop.position}`)}>Show on map</button>
                    {directionsLinks([item.stop.lng, item.stop.lat]).map((l) => (
                      <span key={l.label}> · <a href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a></span>
                    ))}
                  </span>
                  {item.stop.after_road < stops.length && (
                    <span className="fine">
                      Rest of the route from here:{" "}
                      {googleParts(stops.slice(item.stop.after_road), [item.stop.lng, item.stop.lat]).map((p, k, all) => (
                        <span key={p.href}>{k > 0 && ", "}<a href={p.href} target="_blank" rel="noopener noreferrer">Google Maps{all.length > 1 ? `: ${p.label}` : ""}</a></span>
                      ))}
                      {" · "}
                      {appleParts(stops.slice(item.stop.after_road), [item.stop.lng, item.stop.lat]).map((p, k, all) => (
                        <span key={p.href}>{k > 0 && ", "}<a href={p.href} target="_blank" rel="noopener noreferrer">Apple Maps{all.length > 1 ? `: ${p.label}` : ""}</a></span>
                      ))}
                    </span>
                  )}
                </div>
                <span />
              </li>
            ))}
          </ol>
          {stops.length > 0 && <p className="go-links route-go">
            {googleParts(stops, location ? [location.lng, location.lat] : null).map((p) => (
              <a key={p.href} href={p.href} target="_blank" rel="noopener noreferrer">Google Maps: {p.label}{location ? ", from the meet spot" : ""}</a>
            ))}
            {appleParts(stops, location ? [location.lng, location.lat] : null).map((p) => (
              <a key={p.href} href={p.href} target="_blank" rel="noopener noreferrer">Apple Maps: {p.label}{location ? ", from the meet spot" : ""}</a>
            ))}
          </p>}
          {stops.length > 0 && <p>
            <button type="button" className="link" onClick={() => {
              if (getRoute().length && !window.confirm("Replace your day route with this one?")) return;
              setRoute(stops);
              setCopied(true);
            }}>{copied ? "Copied to your day route" : "Copy to my day route"}</button>
          </p>}
        </section>
      )}

      {ev.status === "scheduled" && !past && me && (
        <section aria-labelledby="rsvp">
          <h2 id="rsvp">Are you going?</h2>
          <div className="seg">
            {(Object.keys(RSVP_LABEL) as RsvpStatus[]).map((s) => (
              <button key={s} type="button" aria-pressed={my === s} disabled={busy} onClick={() => rsvp(s)}>{RSVP_LABEL[s]}</button>
            ))}
          </div>
        </section>
      )}

      {(["going", "maybe"] as RsvpStatus[]).map((s) => byStatus(s).length > 0 && (
        <section key={s}>
          <h3>{RSVP_LABEL[s]} ({byStatus(s).length})</h3>
          <ul className="people">{byStatus(s).map((r) => <PersonRow key={r.user_id} person={r.person!} />)}</ul>
        </section>
      ))}

      {manager && (
        <section aria-labelledby="manage-event">
          <h2 id="manage-event">Manage</h2>
          <p className="fine">
            Chat posts: {[
              ev.announce_on_create ? "when created" : null,
              ev.remind_before_minutes ? `${minutesText(ev.remind_before_minutes)} before` : null,
              ev.remind_day_of ? "the day of" : null,
            ].filter(Boolean).join(", ") || "none"}.
          </p>
          <div className="row">
            <button type="button" className="button ghost small" onClick={() => setEditing(true)}>Edit</button>
            {ev.status === "scheduled" && <button type="button" className="button ghost small" disabled={busy} onClick={cancel}>Cancel event</button>}
            {ev.status === "cancelled" && (
              <button type="button" className="button ghost small" disabled={busy} onClick={putBack}>
                Put it back on
              </button>
            )}
            <button type="button" className="link danger" disabled={busy} onClick={remove}>Delete</button>
          </div>
        </section>
      )}
      {error && <p className="hint warn" role="alert">{error}</p>}
    </div>
  );
}
