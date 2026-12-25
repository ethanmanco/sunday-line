/**
 * Good roads along the way (plan 121): from one town to another, the roads worth
 * driving out of the way for, and the best few that fit in the time to spare.
 *
 * Everything here runs in the browser. The routing service is asked for two
 * things (lib/tripApi.ts): the fastest way, and one table of driving times
 * between the two towns and both ends of each road near it.
 */
import { pastTurn, pointAlong } from "./roadDirections";
import { cellKey, type RoadOnMap } from "./roadData";

type LL = [number, number];

/** A road has to score this and be this long to be worth a detour. */
const MIN_SCORE = 65;
const MIN_MILES = 2;
/** Roads in one table: the service takes 3,500 pairs, and each road has two ends (58 x 58 = 3,364). */
export const MAX_ROADS = 28;
/** Roads in one trip: two stops each at most, and Google Maps takes nine. */
export const MAX_PICKS = 4;

const RAD = Math.PI / 180;
/** Miles between two points, close enough for a few hundred miles and much quicker than the exact way. */
function miles(a: LL, b: LL): number {
  const x = (b[0] - a[0]) * RAD * Math.cos(((a[1] + b[1]) / 2) * RAD);
  return Math.hypot(x, (b[1] - a[1]) * RAD) * 3958.8;
}
const lengthOf = (line: LL[]) => line.slice(1).reduce((t, p, i) => t + miles(line[i], p), 0);

/** Points along a line about this far apart. */
function every(line: LL[], step: number): LL[] {
  const out: LL[] = [line[0]];
  let since = 0;
  for (let i = 1; i < line.length; i++) {
    const leg = miles(line[i - 1], line[i]);
    // A long straight piece gets its own points too.
    for (let at = step - since; at <= leg; at += step) {
      const t = at / leg;
      out.push([line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]);
    }
    since = (since + leg) % step;
  }
  out.push(line[line.length - 1]);
  return out;
}

/** How far off the fastest way to look, in miles, for this many minutes to spare. */
export const reach = (extra: number) => Math.max(3, extra * 0.5);

/** The one-degree squares within reach of a route. */
export function squaresAlong(line: LL[], extra: number): string[] {
  const dy = reach(extra) / 69;
  const keys = new Set<string>();
  for (const [x, y] of every(line, 4)) {
    const dx = dy / Math.cos(y * RAD);
    for (const sx of [-dx, 0, dx]) for (const sy of [-dy, 0, dy]) keys.add(cellKey(y + sy, x + sx));
  }
  return [...keys];
}

/** How much of a road a route drives, from 0 to 1. */
export function covered(road: LL[], route: LL[]): number {
  const near = 0.035;
  const grid = new Map<string, LL[]>();
  const at = (p: LL, dx = 0, dy = 0) => `${Math.floor(p[0] * 200) + dx},${Math.floor(p[1] * 200) + dy}`;
  for (const p of every(route, 0.02)) {
    const k = at(p);
    const list = grid.get(k);
    if (list) list.push(p);
    else grid.set(k, [p]);
  }
  const total = lengthOf(road);
  const n = 40;
  let hit = 0;
  for (let i = 0; i <= n; i++) {
    const p = pointAlong(road, (total * i * 0.999) / n);
    if ([-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => grid.get(at(p, dx, dy))?.some((q) => miles(p, q) < near)))) hit++;
  }
  return hit / (n + 1);
}

export interface TripRoad {
  road: RoadOnMap;
  miles: number;
  /** What driving it is worth: its length, more for a better road. */
  worth: number;
}

/** The good roads near a route: ones it already drives, and the best of the rest, most promising first. */
export function roadsNear(roads: RoadOnMap[], route: LL[], extra: number): { onWay: TripRoad[]; near: TripRoad[] } {
  const samples = every(route, Math.max(0.5, lengthOf(route) / 500));
  const far = reach(extra);
  const off = (p: LL) => {
    let best = Infinity;
    for (const q of samples) best = Math.min(best, miles(p, q));
    return best;
  };
  const onWay: TripRoad[] = [];
  const near: { r: TripRoad; rank: number }[] = [];
  const seen = new Set<string>();
  for (const road of roads) {
    const mi = road.length_m / 1609.344;
    if (seen.has(road.id) || road.category !== "drivers" || /^I[- ]?\d/.test(road.ref ?? road.name) || road.excluded.length || road.scores.overall < MIN_SCORE || mi < MIN_MILES || road.coords.length < 2) continue;
    seen.add(road.id);
    const a = off(road.start as LL);
    if (a > far * 2) continue;
    const d = a + off(road.end as LL);
    if (d > far * 2) continue;
    const r: TripRoad = { road, miles: mi, worth: (road.scores.overall - 50) * mi };
    // Both ends right by the route: it may drive the road already.
    if (d < 2 && covered(road.coords as LL[], route) > 0.8) onWay.push(r);
    else near.push({ r, rank: r.worth / (d + 3) });
  }
  near.sort((x, y) => y.rank - x.rank);
  onWay.sort((x, y) => y.road.scores.overall - x.road.scores.overall);
  return { onWay, near: near.slice(0, MAX_ROADS).map((x) => x.r) };
}

/** The points to ask times between: the two towns, then each road's start and end. */
export const tablePoints = (from: LL, to: LL, near: TripRoad[]): LL[] => [from, to, ...near.flatMap(({ road }) => [road.start as LL, road.end as LL])];

/** Minutes between those points; null where there's no way. */
export type Times = (number | null)[][];
export interface Leg {
  /** Which of the roads near the route. */
  i: number;
  /** Driven end to start. */
  reversed: boolean;
}

const time = (t: Times, a: number, b: number) => t[a]?.[b] ?? Infinity;
const inAt = (l: Leg) => 2 + l.i * 2 + (l.reversed ? 1 : 0);
const outAt = (l: Leg) => 2 + l.i * 2 + (l.reversed ? 0 : 1);

/**
 * Minutes along a road itself. A faster way between its ends (a highway beside
 * it, a road that loops back) isn't driving it, so never less than the road
 * takes at its limit.
 */
function along(t: Times, near: TripRoad[], l: Leg): number {
  const { road, miles: mi } = near[l.i];
  return Math.max(time(t, inAt(l), outAt(l)), (mi / (road.speed?.max || 55)) * 60);
}

/** The quickest order and directions for these roads, and the minutes they add to the fastest way. */
export function bestPath(t: Times, near: TripRoad[], picks: number[]): { legs: Leg[]; added: number } {
  // The quickest way to have driven a set of the roads and be at the end of one of them, for every set.
  type Way = { min: number; legs: Leg[] };
  const legs = picks.flatMap((i): Leg[] => [{ i, reversed: false }, { i, reversed: true }]);
  let ways = new Map<string, Way>([["", { min: 0, legs: [] }]]);
  for (let n = 0; n < picks.length; n++) {
    const next = new Map<string, Way>();
    for (const w of ways.values()) {
      const at = w.legs.length ? outAt(w.legs[w.legs.length - 1]) : 0;
      for (const l of legs) {
        if (w.legs.some((x) => x.i === l.i)) continue;
        const min = w.min + time(t, at, inAt(l)) + along(t, near, l);
        const all = [...w.legs, l];
        const key = `${all.map((x) => x.i).sort((a, b) => a - b).join(",")}:${l.i}${l.reversed ? "r" : ""}`;
        if (min < (next.get(key)?.min ?? Infinity)) next.set(key, { min, legs: all });
      }
    }
    ways = next;
  }
  let best = { legs: [] as Leg[], added: picks.length ? Infinity : 0 };
  if (picks.length) for (const w of ways.values()) {
    const added = w.min + time(t, outAt(w.legs[w.legs.length - 1]), 1) - time(t, 0, 1);
    if (added < best.added) best = { legs: w.legs, added };
  }
  return best;
}

export interface Detour {
  i: number;
  /** Minutes it adds on its own. */
  added: number;
}

/** The most minutes a road is worth on its own: about one for each good mile at a middling score, more for a great road. */
const mostMinutes = (r: TripRoad) => 3 + r.worth / 10;

/** The roads that fit in the time on their own and are worth it, best value first. */
export function detours(t: Times, near: TripRoad[], extra: number, limit = 10): Detour[] {
  return near
    .map((_, i) => ({ i, added: bestPath(t, near, [i]).added }))
    .filter((d) => d.added <= extra && d.added <= mostMinutes(near[d.i]))
    .sort((a, b) => near[b.i].worth / (Math.max(b.added, 0) + 6) - near[a.i].worth / (Math.max(a.added, 0) + 6))
    .slice(0, limit);
}

/** The most good road for the time: one road at a time, the best value for the minutes each adds to the trip so far. */
export function bestMix(t: Times, near: TripRoad[], from: Detour[], extra: number): number[] {
  const picks: number[] = [];
  let added = 0;
  while (picks.length < MAX_PICKS) {
    let best: { i: number; value: number; added: number } | null = null;
    for (const { i } of from) {
      if (picks.includes(i)) continue;
      const all = bestPath(t, near, [...picks, i]).added;
      if (all > extra) continue;
      const value = near[i].worth / (Math.max(all - added, 0) + 4);
      if (!best || value > best.value) best = { i, value, added: all };
    }
    if (!best) break;
    picks.push(best.i);
    added = best.added;
  }
  return picks;
}

/**
 * The stops for a trip, in order: one just past the turn onto each road, so the
 * maps app has to take it (plan 120). `hold`: roads the route left early that
 * way, which get a second stop just before their far end.
 */
export function tripStops(near: TripRoad[], legs: Leg[], hold: Set<string>): LL[] {
  return legs.flatMap(({ i, reversed }) => {
    const line = near[i].road.coords as LL[];
    const on = pastTurn(line, reversed ? 1 : 0);
    return hold.has(near[i].road.id) ? [on, pastTurn(line, reversed ? 0 : 1)] : [on];
  });
}

const ll = (p: LL) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`;

/** The trip in your own maps app. It starts from wherever you are, so nothing here says where that is. */
export function tripLinks(stops: LL[], to: LL): { label: string; href: string }[] {
  const way = encodeURIComponent(stops.map(ll).join("|"));
  return [
    { label: "Google Maps", href: `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${ll(to)}${way && `&waypoints=${way}`}` },
    { label: "Apple Maps", href: `https://maps.apple.com/directions?destination=${ll(to)}${stops.map((p) => `&waypoint=${ll(p)}`).join("")}&mode=driving` },
  ];
}

/** "3 h 5 min". */
export function minutes(m: number): string {
  const all = Math.max(0, Math.round(m));
  const h = Math.floor(all / 60);
  return [h ? `${h} h` : "", all % 60 || !h ? `${all % 60} min` : ""].filter(Boolean).join(" ");
}
