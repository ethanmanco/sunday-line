import { useSyncExternalStore } from "react";
import type { LoopAsk } from "./loop";
import type { LL } from "./mapShell";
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
  /** With no destination: minutes in all, and miles from home (plan 180). */
  loop: LoopAsk;
  trip: Trip | null;
  picks: number[];
  drive: Drive | null;
}
export const LOOP_START: LoopAsk = { total: 120, out: 40 };
let kept: KeptTrip | null = null;
export const keptTrip = () => kept;
export const keepTrip = (t: KeptTrip) => {
  kept = t;
};

let asks = 0;
const heard = new Set<() => void>();
/**
 * The search asked for a trip (plan 148), to a town or with none picked yet.
 * Handed over in memory, not in the address: a place someone types isn't sent
 * anywhere until they plan the trip. Where they start and the time to spare
 * stay from the last trip; its stops and roads go.
 */
export function tripTo(to: TripPlace | null) {
  if (to && to.label !== kept?.to?.label) kept = { from: kept?.from ?? null, to, via: [], extra: kept?.extra ?? 30, loop: kept?.loop ?? LOOP_START, trip: null, picks: [], drive: null };
  asks++;
  heard.forEach((f) => f());
}

/** Counts up with each ask, so a trip page that's already open starts over from what's kept. */
export const useTripAsks = () => useSyncExternalStore((f) => {
  heard.add(f);
  return () => heard.delete(f);
}, () => asks, () => 0);
