/** Working a trip out in the browser (plan 121): the scoring in trip.ts, with the site's own routing address for the driving times. */
import { stopFor, type RouteStop } from "./dayRoute";
import { lightRoads, loadIndex, passingRoads } from "./roadData";
import { haversineMi } from "./roads";
import { bestMix, bestPath, covered, detours, listed, maxRoads, roadsNear, squaresAlong, tablePoints, tripStops, type Detour, type Leg, type Times, type TripRoad } from "./trip";
import { askTrip, route, TripFailed, type TripError, type Way } from "./tripApi";
import { keepWhole, tripPoints, type Spot } from "./tripPlaces";
import { MAX_TRIP_MILES } from "./tripRequest";
import type { TripPlace } from "./tripTo";

type LL = [number, number];

export { TripFailed, type TripError };

export interface Trip {
  fastest: Way;
  extra: number;
  /** Good roads the fastest way already drives. */
  onWay: TripRoad[];
  near: TripRoad[];
  times: Times;
  /** Good roads that fit in the time, best first. */
  worth: Detour[];
  /** The best few together, to start from. */
  mix: number[];
  /** The person's own stops in between, in order; a road they picked is two. */
  vias: LL[];
  /** Where it ends: the place picked, or the far end of a road. */
  to: LL;
}

// The last fastest way: another "time to spare" doesn't ask for it again. In memory only.
let lastWay: { key: string; way: Way } | null = null;

/** A picked road's line. One that's gone from the map since is just the point it was listed at. */
async function withLine({ point, road, line }: TripPlace): Promise<Spot> {
  if (!road) return { point, line };
  return { point, line: (await lightRoads(road.cell)).find((r) => r.id === road.id)?.coords as LL[] | undefined };
}

/** The good roads between two places, by way of any stops in between, that fit in `extra` minutes. */
export async function planTrip(places: TripPlace[], extra: number, signal: AbortSignal): Promise<Trip> {
  const { from, vias, to, roads: whole } = tripPoints(await Promise.all(places.map(withLine)));
  signal.throwIfAborted();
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
      const { onWay, near, less } = roadsNear(await passingRoads(k), fastest.line, extra);
      roads.push(...[...onWay, ...near, ...less].map((r) => r.road));
    }
  }));
  signal.throwIfAborted();
  // A road they picked is in the trip already, never a detour from it.
  const mine = new Set(places.map((p) => p.road?.id));
  const { onWay, near: good, less } = roadsNear(roads.filter((r) => !mine.has(r.id)), fastest.line, extra, vias.length);
  // Where the route itself meets them: a town's point can be off any road, which the times need.
  const ask = async (list: TripRoad[]) => {
    const points = tablePoints(fastest.line[0], fastest.line[fastest.line.length - 1], list, vias.map((p, i) => fastest.line[fastest.at[i + 1]] ?? p));
    return keepWhole((await askTrip<{ minutes: Times }>({ kind: "table", points }, signal)).minutes, whole, vias.length);
  };
  // Too many for one table: the lesser roads are timed first, and only those that cost next to nothing take a place in it (plan 155).
  const room = maxRoads(vias.length);
  const extras = good.length + less.length <= room ? less
    : await ask(less).then((t) => detours(t, less, extra, vias.length).map((d) => less[d.i]), () => []);
  signal.throwIfAborted();
  const near = [...good.slice(0, room - extras.length), ...extras];
  const none = { fastest, extra, onWay, near, times: [], worth: [], mix: [], vias, to };
  if (!near.length) return none;
  const times = await ask(near);
  const fit = detours(times, near, extra, vias.length);
  const mix = bestMix(times, near, fit, extra, vias.length);
  return { ...none, times, worth: listed(near, fit, mix), mix };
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
