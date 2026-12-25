import { useSyncExternalStore } from "react";
import type { LL } from "./mapShell";
import { norm, type Places } from "./places";
import type { Drive, Trip } from "./planTrip";

/** A town, address or road picked for a trip. */
export interface TripPlace {
  /** The part before the first comma is its short name. */
  label: string;
  point: LL;
  /** A road from the map (plan 151): its line is loaded when the trip is planned. */
  road?: { id: string; cell: string };
  /** Your own location: the nearest town, which is what `point` is, so your exact spot is never sent or kept (plan 153). */
  me?: string;
  /** A road a member added, already here. */
  line?: LL[];
}

/** The trip on the page, kept while the app is open so a road's page can come back to it. Never saved. */
export interface KeptTrip {
  from: TripPlace | null;
  to: TripPlace | null;
  /** Stops of their own in between, in order; null for a box not filled in yet. */
  via: (TripPlace | null)[];
  extra: number;
  trip: Trip | null;
  picks: number[];
  drive: Drive | null;
}
let kept: KeptTrip | null = null;
export const keptTrip = () => kept;
export const keepTrip = (t: KeptTrip) => {
  kept = t;
};

/**
 * A trip in a link someone shares (plan 160): /trip#knoxville-tn/asheville-nc/60,
 * two towns and the minutes to spare. After the #, so it isn't sent to the server.
 */
export function linkedTrip(hash: string): { from: string; to: string; extra: number } | null {
  const m = /^#([a-z0-9-]+-[a-z]{2})\/([a-z0-9-]+-[a-z]{2})(?:\/(\d{1,3}))?$/i.exec(hash);
  if (!m) return null;
  return { from: m[1].toLowerCase(), to: m[2].toLowerCase(), extra: Math.min(180, Math.max(15, Math.round(Number(m[3] ?? 30) / 15) * 15)) };
}
/** The town a link names, the biggest if a state has two. */
export function linkedTown(d: Places, name: string): TripPlace | null {
  const town = name.slice(0, -3).replaceAll("-", " "), st = name.slice(-2).toUpperCase();
  const i = d.places.findIndex((p, n) => p[1] === st && (d.norm[n] ?? norm(p[0])) === town);
  return i < 0 ? null : { label: `${d.places[i][0]}, ${st}`, point: [d.places[i][2], d.places[i][3]] };
}

let asks = 0;
const heard = new Set<() => void>();
/**
 * The search asked for a trip (plan 148), to a town or with none picked yet.
 * Handed over in memory, not in the address: a place someone types isn't sent
 * anywhere until they plan the trip. Where they start and the time to spare
 * stay from the last trip; its stops and roads go.
 */
export function tripTo(to: TripPlace | null) {
  if (to && to.label !== kept?.to?.label) kept = { from: kept?.from ?? null, to, via: [], extra: kept?.extra ?? 30, trip: null, picks: [], drive: null };
  asks++;
  heard.forEach((f) => f());
}

/** Counts up with each ask, so a trip page that's already open starts over from what's kept. */
export const useTripAsks = () => useSyncExternalStore((f) => {
  heard.add(f);
  return () => heard.delete(f);
}, () => asks, () => 0);
