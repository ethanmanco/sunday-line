/** Working a trip out in the browser (plan 121): the scoring in trip.ts, with the site's own routing address for the driving times. */
import { stopFor, type RouteStop } from "./dayRoute";
import { loadIndex, passingRoads } from "./roadData";
import { haversineMi } from "./roads";
import { bestMix, bestPath, covered, detours, roadsNear, squaresAlong, tablePoints, tripStops, type Detour, type Leg, type Times, type TripRoad } from "./trip";
import { askTrip, route, TripFailed, type TripError, type Way } from "./tripApi";
import { MAX_TRIP_MILES } from "./tripRequest";

type LL = [number, number];

export { TripFailed, type TripError };

export interface Trip {
  fastest: Way;
  extra: number;
  /** Good roads the fastest way already drives. */
  onWay: TripRoad[];
  near: TripRoad[];
  times: Times;
  /** Roads worth the detour, best first. */
  worth: Detour[];
  /** The best few together, to start from. */
  mix: number[];
  /** The person's own stops in between, in order. */
  vias: LL[];
}

// The last fastest way: another "time to spare" doesn't ask for it again. In memory only.
let lastWay: { key: string; way: Way } | null = null;

/** The good roads between two towns, by way of any stops in between, that fit in `extra` minutes. */
export async function planTrip(from: LL, to: LL, vias: LL[], extra: number, signal: AbortSignal): Promise<Trip> {
  const all = [from, ...vias, to];
  if (all.slice(1).reduce((sum, p, i) => sum + haversineMi(all[i], p), 0) > MAX_TRIP_MILES) throw new TripFailed("far");
  const key = all.join();
  const fastest = lastWay?.key === key ? lastWay.way : await route(all, signal);
  if (fastest.line.length < 2) throw new TripFailed("no-way");
  lastWay = { key, way: fastest };
  const { cells } = await loadIndex();
  const squares = squaresAlong(fastest.line, extra).filter((k) => cells[k]);
  const roads: Parameters<typeof roadsNear>[0] = [];
  // A few at a time, keeping only what could make the list: a long trip crosses many squares.
  const left = [...squares];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let k = left.pop(); k; k = left.pop()) {
      if (signal.aborted) return;
      const { onWay, near } = roadsNear(await passingRoads(k), fastest.line, extra);
      roads.push(...onWay.map((r) => r.road), ...near.map((r) => r.road));
    }
  }));
  signal.throwIfAborted();
  const { onWay, near } = roadsNear(roads, fastest.line, extra, vias.length);
  const none = { fastest, extra, onWay, near, times: [], worth: [], mix: [], vias };
  if (!near.length) return none;
  // Where the route itself meets them: a town's point can be off any road, which the times need.
  const { minutes: times } = await askTrip<{ minutes: Times }>({ kind: "table", points: tablePoints(fastest.line[0], fastest.line[fastest.line.length - 1], near, vias.map((p, i) => fastest.line[fastest.at[i + 1]] ?? p)) }, signal);
  const worth = detours(times, near, extra, vias.length);
  return { ...none, times, worth, mix: bestMix(times, near, worth, extra, vias.length) };
}

export interface Drive {
  legs: Leg[];
  stops: LL[];
  way: Way;
  /** Minutes over the fastest way. */
  added: number;
}

/**
 * The drive with these roads in it, checked: routed through its stops, and any
 * road that leaves early gets a second stop near its far end.
 */
export async function drive(trip: Trip, picks: number[], signal: AbortSignal): Promise<Drive> {
  const { near, times, fastest } = trip;
  if (!picks.length) return { legs: [], stops: trip.vias, way: fastest, added: 0 };
  const { legs, order } = bestPath(times, near, picks, trip.vias.length);
  const ends = [fastest.line[0], fastest.line[fastest.line.length - 1]];
  const go = async (hold: Set<string>) => {
    const stops = tripStops(near, order, hold, trip.vias);
    return { stops, way: await route([ends[0], ...stops, ends[1]], signal) };
  };
  let out = await go(new Set());
  const early = legs.map((l) => near[l.i].road).filter((r) => covered(r.coords as LL[], out.way.line) < 0.9);
  if (early.length) out = await go(new Set(early.map((r) => r.id)));
  return { legs, ...out, added: out.way.minutes - fastest.minutes };
}

/** A trip's road as a day route stop, for the map and "Add to day route". */
export const asStop = (r: TripRoad, reversed = false): RouteStop => ({ ...stopFor(r.road), reversed });
