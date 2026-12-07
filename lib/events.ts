import type { SpotCategory, SpotKind } from "./spots";

export interface GroupEvent {
  id: string;
  group_id: string;
  created_by: string | null;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string | null;
  timezone: string;
  status: "scheduled" | "cancelled";
  location_release_minutes: number | null;
  announce_on_create: boolean;
  remind_before_minutes: number | null;
  remind_day_of: boolean;
}

export interface EventLocation {
  event_id: string;
  spot_id: string | null;
  name: string;
  kind: SpotKind;
  category: SpotCategory | null;
  lat: number;
  lng: number;
  line: string | null;
  notes: string | null;
}

/** A road on a meet's route (11.87), in driving order. */
export interface EventRoad {
  event_id: string;
  position: number;
  road_id: string;
  name: string;
  from_lng: number;
  from_lat: number;
  to_lng: number;
  to_lat: number;
  line: string | null;
  miles: number | null;
}

/** An event route as day-route stops (driven from -> to), for directions and the map. */
export function routeStops(roads: EventRoad[]): import("./dayRoute").RouteStop[] {
  return [...roads].sort((a, b) => a.position - b.position).map((r) => ({
    id: r.road_id, name: r.name, near: null, state: null, cell: null,
    start: [r.from_lng, r.from_lat], end: [r.to_lng, r.to_lat], line: r.line ?? "", miles: r.miles ?? 0,
  }));
}

/** Day-route stops as what set_event_route takes. */
export function routePayload(stops: import("./dayRoute").RouteStop[]) {
  return stops.map((s) => ({
    road_id: s.id, name: s.name, line: s.line, miles: Math.round(s.miles * 10) / 10,
    from: s.reversed ? s.end : s.start, to: s.reversed ? s.start : s.end,
  }));
}

export type StopPurpose = "regroup" | "meet" | "food" | "fuel" | "finish" | "other";

export const STOP_PURPOSE_LABEL: Record<StopPurpose, string> = {
  regroup: "Regroup", meet: "Second meet spot", food: "Food", fuel: "Gas", finish: "Finish", other: "Stop",
};

/** A stop on a meet's route: after road after_road (0 = before the first road). */
export interface EventStop {
  event_id: string;
  position: number;
  after_road: number;
  purpose: StopPurpose;
  at: string | null;
  note: string | null;
  spot_id: string | null;
  name: string;
  kind: SpotKind | null;
  category: SpotCategory | null;
  lat: number;
  lng: number;
}

/** A stop being edited: a spot, or (spot_id null) the end of road after_road. */
export interface StopDraft {
  key: string;
  spot_id: string | null;
  after_road: number;
  purpose: StopPurpose;
  /** datetime-local text, or "". */
  at: string;
  note: string;
}

export const MAX_EVENT_STOPS = 10;

export function stopDrafts(stops: EventStop[]): StopDraft[] {
  return [...stops].sort((a, b) => a.position - b.position).map((s) => ({
    key: `${s.position}`, spot_id: s.spot_id, after_road: s.after_road, purpose: s.purpose,
    at: s.at ? toLocalInput(s.at) : "", note: s.note ?? "",
  }));
}

/** Drafts in driving order: by the road they follow, then as listed. */
export function inDrivingOrder(drafts: StopDraft[]): StopDraft[] {
  return drafts.map((d, i) => ({ d, i })).sort((a, b) => a.d.after_road - b.d.after_road || a.i - b.i).map((x) => x.d);
}

/**
 * Move a stop one place up or down the drive: past the stop next to it, or
 * past the road next to it (then it sits after the road before, or after the
 * road it passed). A stop at the end of a road can't go before the first road.
 */
export function moveStopDraft(drafts: StopDraft[], key: string, by: -1 | 1, roadCount: number): StopDraft[] {
  const list = inDrivingOrder(drafts);
  const i = list.findIndex((d) => d.key === key);
  if (i < 0) return drafts;
  const me = list[i];
  const next = list[i + by];
  if (next && next.after_road === me.after_road) {
    [list[i], list[i + by]] = [next, me];
    return list;
  }
  const slot = me.after_road + by;
  if (slot < (me.spot_id ? 0 : 1) || slot > roadCount) return drafts;
  const moved = { ...me, after_road: slot };
  const rest = list.filter((d) => d.key !== key);
  // Going up it lands last after the road before; going down, first after the road it passed.
  const at = by < 0
    ? rest.findIndex((d) => d.after_road > slot)
    : rest.findIndex((d) => d.after_road >= slot);
  rest.splice(at < 0 ? rest.length : at, 0, moved);
  return rest;
}

/** Stops after road `k` (1-based) is taken off the route: the ones after it follow the road before. */
export function dropRoadFromStops(drafts: StopDraft[], k: number): StopDraft[] {
  return drafts.map((d) => (d.after_road >= k ? { ...d, after_road: d.after_road - 1 } : d));
}

/** Drafts as what set_event_stops takes, in driving order; road-end stops with no road before them are dropped. */
export function stopsPayload(drafts: StopDraft[], roadCount: number) {
  return inDrivingOrder(drafts.map((d) => ({ ...d, after_road: Math.min(d.after_road, roadCount) })))
    .filter((d) => (d.spot_id ? true : d.after_road >= 1))
    .map((d) => ({
      spot_id: d.spot_id, after_road: d.after_road, purpose: d.purpose,
      at: d.at ? new Date(d.at).toISOString() : null, note: d.note.trim() || null,
    }));
}

export type RouteItem<R> = { type: "road"; road: R; index: number } | { type: "stop"; stop: EventStop };

/** The drive in order: stops before the first road, road 1, its stops, road 2, and so on. */
export function routeTimeline<R>(roads: R[], stops: EventStop[]): RouteItem<R>[] {
  const sorted = [...stops].sort((a, b) => a.after_road - b.after_road || a.position - b.position);
  const at = (n: number) => sorted.filter((s) => Math.min(s.after_road, roads.length) === n).map((stop) => ({ type: "stop" as const, stop }));
  return [...at(0), ...roads.flatMap((road, i) => [{ type: "road" as const, road, index: i }, ...at(i + 1)])];
}

/** "10:15 AM" in the event's time zone, with the day if it's not the start's day. */
export function stopTime(iso: string, tz: string, startIso: string): string {
  const day = (s: string) => new Date(s).toLocaleDateString("en-US", { timeZone: tz });
  const d = new Date(iso);
  const time = d.toLocaleTimeString(undefined, { timeZone: tz, hour: "numeric", minute: "2-digit" });
  return day(iso) === day(startIso) ? time : `${d.toLocaleDateString(undefined, { timeZone: tz, weekday: "short" })} ${time}`;
}

export type RsvpStatus = "going" | "maybe" | "no";

export const RSVP_LABEL: Record<RsvpStatus, string> = { going: "Going", maybe: "Maybe", no: "Can't make it" };

/** When the location is shared, before the start. null = right away. */
export const RELEASE_PRESETS: [string, number | null][] = [
  ["Right away", null],
  ["1 hour before", 60],
  ["3 hours before", 180],
  ["1 day before", 1440],
  ["2 days before", 2880],
  ["1 week before", 10080],
];

export const REMINDER_PRESETS: [string, number | null][] = [
  ["No reminder", null],
  ["1 day before", 1440],
  ["2 days before", 2880],
  ["1 week before", 10080],
];

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Chicago";
  } catch {
    return "America/Chicago";
  }
}

/** "Sat, Nov 22, 9:00 AM" in the event's time zone (plus the zone if it differs from yours). */
export function eventWhen(iso: string, tz: string, withYear = false): string {
  const d = new Date(iso);
  const text = d.toLocaleString(undefined, {
    timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    ...(withYear ? { year: "numeric" } : {}),
  });
  if (tz === browserTimeZone()) return text;
  const zone = d.toLocaleString(undefined, { timeZone: tz, timeZoneName: "short" }).split(" ").pop();
  return `${text} ${zone}`;
}

export function minutesText(m: number): string {
  if (m % 10080 === 0) return `${m / 10080} ${m === 10080 ? "week" : "weeks"}`;
  if (m % 1440 === 0) return `${m / 1440} ${m === 1440 ? "day" : "days"}`;
  if (m % 60 === 0) return `${m / 60} ${m === 60 ? "hour" : "hours"}`;
  return `${m} minutes`;
}

export function releaseAt(e: GroupEvent): Date | null {
  return e.location_release_minutes === null ? null : new Date(new Date(e.starts_at).getTime() - e.location_release_minutes * 60000);
}

/** For a datetime-local input: the given time in the browser's zone. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
