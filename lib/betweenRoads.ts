/**
 * The way between a day's roads (plan 136): the plate cameras on it, and a way
 * around them for the directions. A camera beside one of the roads themselves
 * is never part of this: you came to drive that road.
 *
 * The way is worked out through the same points the directions send to a maps
 * app, so it's close to the way that app will take.
 */
import { alongLine, camerasNear } from "./cameras";
import { entry, exit, linkPoints, type RouteStop, type StopsPerRoad } from "./dayRoute";
import { decodePolyline } from "./polyline";
import { haversineMi } from "./roads";
import { route, type Way } from "./tripApi";

type LL = [number, number];
type Router = typeof route;

export interface Between {
  way: Way;
  /** The cameras on the way that aren't beside one of the roads. */
  cameras: LL[];
}
export interface Around extends Between {
  /** Extra stops after a road (by its place in the route), to keep a maps app on the way around. */
  via: Map<number, LL[]>;
}

const M = 111_320;
/** Rough miles, quick enough for every point of a long way. */
const miles = (a: LL, b: LL) => Math.hypot((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * (M / 1609.344);
/** The service won't route around spots on a way longer than about 93 miles. */
const MAX_APART_MI = 70;
/** Spots in one ask (lib/tripRequest.ts allows this many). */
export const MAX_AVOID = 250;
/** Legs to look at in one go: the service has a limit a minute for the whole site. */
const MAX_LEGS = 5;

/** The points of a line about this many miles apart. */
function every(line: LL[], step: number): LL[] {
  const out: LL[] = [];
  let left = 0;
  for (let i = 1; i < line.length; i++) {
    const leg = miles(line[i - 1], line[i]);
    while (left < leg) {
      const t = left / leg;
      out.push([line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]);
      left += step;
    }
    left -= leg;
  }
  if (line.length) out.push(line[line.length - 1]);
  return out;
}

/**
 * Where to put a stop so a maps app that would drive `usual` takes `other`
 * instead: the middle of each stretch of `other` that misses a camera, by its
 * place in `other`. A stretch that misses none gets no stop: each is one more to
 * clear in the car. Both are points a short way apart (`every`).
 */
export function holdPoints(usual: LL[], other: LL[], cameras: LL[]): number[] {
  const nearest = (p: LL) => usual.reduce((best, q, i) => (miles(p, q) < miles(p, usual[best]) ? i : best), 0);
  const out: number[] = [];
  let from = -1;
  for (let i = 0; i <= other.length; i++) {
    const own = i < other.length && !usual.some((q) => miles(other[i], q) < 0.05);
    if (own && from < 0) from = i;
    if (own || from < 0) continue;
    const run = other.slice(from, i);
    const [a, b] = [nearest(run[0]), nearest(run[run.length - 1])].sort((x, y) => x - y);
    const skipped = usual.slice(Math.max(0, a - 2), b + 3);
    if (run.length > 2 && alongLine(cameras, skipped).length > alongLine(cameras, run).length) out.push(from + Math.floor(run.length / 2));
    from = -1;
  }
  return out;
}

const key = (c: LL) => c.join();
/** The cameras along a way that aren't beside one of the roads. */
async function offRoads(line: LL[], onRoads: Set<string>): Promise<LL[]> {
  return alongLine(await camerasNear(line), line).filter((c) => !onRoads.has(key(c)));
}

/** The way through a route's points as it stands, and the cameras between its roads. */
export async function wayBetween(stops: RouteStop[], per: StopsPerRoad, onRoads: LL[], signal: AbortSignal, ask: Router = route): Promise<Between> {
  const way = await ask(linkPoints(stops, per).map((x) => x.p), signal);
  return { way, cameras: await offRoads(way.line, new Set(onRoads.map(key))) };
}

/** The part of the way from one road to the next, by the points it goes through. */
export function legLine(way: Way, points: { road: number; held?: boolean }[], i: number): LL[] {
  // From this road's own last point to the next road's first.
  const last = points.findLastIndex((p) => p.road === i && !p.held);
  const next = points.findIndex((p) => p.road === i + 1);
  return way.line.slice(way.at[last], way.at[next] + 1);
}

/** How far apart to look at points along a way. */
const STEP_MI = 0.04;
/** The most stops to add to one leg. */
const MAX_HOLDS = 3;
/** A detour has to miss at least one camera for each stop it adds, and for each of this many minutes. */
const MINUTES_EACH = 8;

/** One leg around its cameras: the stops that hold a maps app on that way. Null if there's no way worth it. */
async function legAround(from: RouteStop, to: RouteStop, usual: LL[], ends: [LL, LL], onRoads: Set<string>, signal: AbortSignal, ask: Router): Promise<LL[] | null> {
  const a = exit(from), b = entry(to);
  if (haversineMi(a, b) > MAX_APART_MI) return null;
  const lines = [from, to].map((s) => decodePolyline(s.line) as LL[]);
  // Not one beside a road on the route, or right where the leg starts or ends: there'd be no way through.
  const canMiss = (c: LL) => !onRoads.has(key(c)) && miles(c, a) > 0.05 && miles(c, b) > 0.05 && !lines.some((r) => alongLine([c], r).length);
  const near = every(usual, 0.25);
  const passed = (await offRoads(usual, onRoads)).length;
  const around = (await camerasNear(usual, 0.08))
    .map((c): LL => [c[0], c[1]])
    .filter(canMiss)
    .map((c) => ({ c, d: near.reduce((m, p) => Math.min(m, miles(p, c)), Infinity) }))
    .sort((x, y) => x.d - y.d)
    .map((x) => x.c);
  if (!around.length) return null;

  // A way with fewer cameras. One can swing wide and pass others: those are left out the next time.
  let other: { line: LL[]; left: number } | null = null;
  const met = new Map<string, LL>();
  for (let n = 0; n < 3; n++) {
    const avoid = [...new Map([...met, ...around.map((c) => [key(c), c] as const)]).values()].slice(0, MAX_AVOID);
    const line = (await ask([a, b], signal, avoid)).line;
    const left = await offRoads(line, onRoads);
    if (left.length < (other?.left ?? passed)) other = { line, left: left.length };
    const fresh = left.filter((c) => canMiss(c) && !met.has(key(c)));
    if (!fresh.length) break;
    for (const c of fresh) met.set(key(c), c);
  }
  if (!other) return null;

  // Hold a maps app on it. It only knows stops, so drive it the way it would: each time it strays past a camera, one more stop.
  const pts = every(other.line, STEP_MI);
  let driven = every(usual, STEP_MI);
  let cameras = await offRoads(usual, onRoads);
  let holds: number[] = [];
  let best: { via: LL[]; left: number; minutes: number } | null = null;
  while (cameras.length > other.left) {
    const more = holdPoints(driven, pts, cameras).filter((i) => !holds.includes(i));
    if (!more.length || holds.length + more.length > MAX_HOLDS) break;
    holds = [...holds, ...more].sort((x, y) => x - y);
    const via = holds.map((i) => pts[i]);
    const way = await ask([ends[0], ...via, ends[1]], signal);
    cameras = await offRoads(way.line, onRoads);
    driven = every(way.line, STEP_MI);
    if (cameras.length < (best?.left ?? passed)) best = { via, left: cameras.length, minutes: way.minutes };
  }
  if (!best) return null;
  const missed = passed - best.left;
  if (missed < best.via.length) return null;
  const { minutes } = await ask(ends, signal);
  return best.minutes - minutes <= missed * MINUTES_EACH ? best.via : null;
}

/**
 * The same route, around the cameras between its roads where there's a way
 * worth taking. Each leg is worked out on its own, then the whole drive is
 * checked the way a maps app gets it. Null if nothing got better.
 */
export async function goAround(stops: RouteStop[], per: StopsPerRoad, now: Between, onRoads: LL[], signal: AbortSignal, ask: Router = route): Promise<Around | null> {
  const points = linkPoints(stops, per);
  const roads = new Set(onRoads.map(key));
  const via = new Map<number, LL[]>();
  const todo = stops.slice(1)
    .map((_, i) => ({ i, usual: legLine(now.way, points, i) }))
    .filter((l) => alongLine(now.cameras, l.usual).length)
    .slice(0, MAX_LEGS);
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let l = todo.shift(); l; l = todo.shift()) {
      const { i, usual } = l;
      try {
        const held = await legAround(stops[i], stops[i + 1], usual, [usual[0], usual[usual.length - 1]], roads, signal, ask);
        if (held) via.set(i, held);
      } catch (e) {
        if (signal.aborted) throw e;
        // No other way for this one: it stays as it was.
      }
    }
  }));
  if (!via.size) return null;
  const way = await ask(linkPoints(stops, per, via).map((x) => x.p), signal);
  const cameras = await offRoads(way.line, roads);
  return cameras.length < now.cameras.length ? { way, via, cameras } : null;
}
