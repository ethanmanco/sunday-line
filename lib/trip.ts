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

/**
 * A road has to score this to be worth going well out of the way for. Low enough
 * for flat country, where little scores 65 (plan 154): where there's better, it
 * ranks far ahead.
 */
const GOOD_SCORE = 55;
export const MIN_MILES = 2;
/** Lesser roads count too, when they cost next to nothing (plan 155): the most minutes one may add. */
const mostForScore = (score: number) => (score >= GOOD_SCORE ? Infinity : score >= 45 ? 5 : 2);
const lesser = (r: TripRoad) => r.road.scores.overall < GOOD_SCORE;
/** The most of them to list. */
const LESSER_LISTED = 5;
/** Points in one table: the service takes 3,500 pairs (59 x 59 = 3,481). */
export const MAX_TABLE = 59;
/** Places to stop at between the two ends (plan 139). */
export const MAX_VIAS = 3;
/** Roads in one table: each has two ends. */
export const maxRoads = (vias: number) => Math.min(28, Math.floor((MAX_TABLE - 2 - vias) / 2));
/** Roads in one trip: two stops each at most, and Google Maps takes nine with your own. */
export const maxPicks = (vias: number) => Math.min(4, Math.floor((9 - vias) / 2));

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

/** How far off the fastest way to look, in miles, for this many minutes to spare. Past 45 miles, getting there and back takes most of three hours. */
export const reach = (extra: number) => Math.min(45, Math.max(3, extra * 0.5));

/** The one-degree squares within reach of a route. */
export function squaresAlong(line: LL[], extra: number): string[] {
  const dy = reach(extra) / 69;
  const keys = new Set<string>();
  for (const [x, y] of every(line, 4)) {
    const dx = dy / Math.cos(y * RAD);
    // Halfway out too: far enough north, the reach is wider than a square.
    for (const sx of [-dx, -dx / 2, 0, dx / 2, dx]) for (const sy of [-dy, 0, dy]) keys.add(cellKey(y + sy, x + sx));
  }
  return [...keys];
}

const gridAt = (p: LL, dx = 0, dy = 0) => `${Math.floor(p[0] * 200) + dx},${Math.floor(p[1] * 200) + dy}`;
/** A route's points by small square, made once for each route: many roads are held up against it. */
const grids = new WeakMap<LL[], Map<string, LL[]>>();
function gridOf(route: LL[]): Map<string, LL[]> {
  let grid = grids.get(route);
  if (!grid) {
    grid = new Map();
    for (const p of every(route, 0.02)) {
      const k = gridAt(p);
      const list = grid.get(k);
      if (list) list.push(p);
      else grid.set(k, [p]);
    }
    grids.set(route, grid);
  }
  return grid;
}

/** How much of a road a route drives, from 0 to 1. */
export function covered(road: LL[], route: LL[]): number {
  const near = 0.035;
  const grid = gridOf(route);
  const total = lengthOf(road);
  const n = 40;
  let hit = 0;
  for (let i = 0; i <= n; i++) {
    const p = pointAlong(road, (total * i * 0.999) / n);
    if ([-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => grid.get(gridAt(p, dx, dy))?.some((q) => miles(p, q) < near)))) hit++;
  }
  return hit / (n + 1);
}

/** With more time to spare, a longer and better road beats a short one that costs next to nothing. */
const ease = (extra: number, least: number) => Math.max(least, extra / 8);

export interface TripRoad {
  road: RoadOnMap;
  miles: number;
  /** What driving it is worth: its length, more for a better road. */
  worth: number;
  /** Miles of it the fastest way drives, when the trip starts or ends partway along it. */
  part?: number;
}

/** What a mile of road is worth, by its score: next to nothing below 55, but always more for a better one. */
export const mileWorth = (score: number) => (score >= GOOD_SCORE ? score - 50 : 5 * (score / GOOD_SCORE) ** 5);

/**
 * The good roads near a route: ones it already drives, whatever they score, and
 * the best of the rest, most promising first. `less`: the same for lesser roads
 * (plan 155), a table's worth at most.
 */
export function roadsNear(roads: RoadOnMap[], route: LL[], extra: number, vias = 0): { onWay: TripRoad[]; near: TripRoad[]; less: TripRoad[] } {
  const samples = every(route, Math.max(0.5, lengthOf(route) / 500));
  const far = reach(extra);
  const step = lengthOf(route) / Math.max(1, samples.length - 1);
  /** How far a point is from the route, and how far along it that is. */
  const off = (p: LL): [number, number] => {
    let best = Infinity;
    let at = 0;
    for (let i = 0; i < samples.length; i++) {
      const m = miles(p, samples[i]);
      if (m < best) [best, at] = [m, i];
    }
    return [best, at * step];
  };
  const ends = [route[0], route[route.length - 1]];
  const onWay: TripRoad[] = [];
  const good: { r: TripRoad; rank: number }[] = [];
  const less: { r: TripRoad; rank: number }[] = [];
  const seen = new Set<string>();
  for (const road of roads) {
    const mi = road.length_m / 1609.344;
    if (seen.has(road.id) || road.category !== "drivers" || /^I[- ]?\d/.test(road.ref ?? road.name) || road.excluded.length || mi < MIN_MILES || road.coords.length < 2) continue;
    seen.add(road.id);
    const line = road.coords as LL[];
    const [a, from] = off(road.start as LL);
    if (a > far * 2) continue;
    const [b, to] = off(road.end as LL);
    const d = a + b;
    if (d > far * 2) continue;
    const r: TripRoad = { road, miles: mi, worth: mileWorth(road.scores.overall) * mi };
    // Both ends right by the route: it may drive the road already.
    if (d < 2 && covered(line, route) > 0.8) {
      onWay.push(r);
      continue;
    }
    // Or the trip starts or ends partway along it, which is as much of it as they'll drive (plan 155).
    const on = ends.filter((e) => miles(e, line[0]) <= mi);
    const part = on.length && every(line, 0.02).some((p) => on.some((e) => miles(p, e) < 0.05)) ? covered(line, route) * mi : 0;
    if (part >= MIN_MILES) {
      onWay.push({ ...r, part });
      continue;
    }
    // A guess at the minutes it adds: the way there and back, and some of the road itself.
    if (!lesser(r)) good.push({ r, rank: r.worth / (d * 1.5 + mi + ease(extra, 6)) });
    // A lesser road has to cost almost nothing: what it takes over the stretch of the route it stands in for.
    else less.push({ r, rank: r.worth / (Math.max(0, d * 1.3 + mi - Math.abs(to - from)) + 2) });
  }
  onWay.sort((x, y) => y.road.scores.overall - x.road.scores.overall);
  const top = (list: typeof good) => list.sort((x, y) => y.rank - x.rank).map((x) => x.r);
  return { onWay, near: together(top(good)).slice(0, maxRoads(vias)), less: top(less).slice(0, maxRoads(vias)) };
}

/** Pieces of one road this close, end to end, are driven together. */
const PIECE_GAP = 3;
/**
 * The list with each road's next pieces right behind it: a short one looks poor
 * from the route, but costs nothing once the trip is there (plan 156).
 */
function together(list: TripRoad[]): TripRoad[] {
  const name = (r: TripRoad) => r.road.ref ?? r.road.name;
  const tips = ({ road }: TripRoad) => [road.start as LL, road.end as LL];
  const out = new Set<TripRoad>();
  const add = (r: TripRoad) => {
    if (out.has(r)) return;
    out.add(r);
    for (const o of list) if (name(o) === name(r) && tips(o).some((p) => tips(r).some((q) => miles(p, q) < PIECE_GAP))) add(o);
  };
  list.forEach(add);
  return [...out];
}

/** The points to ask times between: the two towns, then each road's start and end, then the stops in between. */
export const tablePoints = (from: LL, to: LL, near: TripRoad[], vias: LL[] = []): LL[] => [from, to, ...near.flatMap(({ road }) => [road.start as LL, road.end as LL]), ...vias];

/** Minutes between those points; null where there's no way. */
export type Times = (number | null)[][];
export interface Leg {
  /** Which of the roads near the route. */
  i: number;
  /** Driven end to start. */
  reversed: boolean;
}

/** One of the person's own stops, by its place in their list. */
export interface Via { via: number }
export type Step = Leg | Via;
const isVia = (s: Step): s is Via => "via" in s;

const time = (t: Times, a: number, b: number) => t[a]?.[b] ?? Infinity;
const inAt = (l: Leg) => 2 + l.i * 2 + (l.reversed ? 1 : 0);
const outAt = (l: Leg) => 2 + l.i * 2 + (l.reversed ? 0 : 1);
const viaAt = (near: TripRoad[], n: number) => 2 + near.length * 2 + n;

/**
 * Minutes along a road itself. A faster way between its ends (a highway beside
 * it, a road that loops back) isn't driving it, so never less than the road
 * takes at its limit.
 */
function along(t: Times, near: TripRoad[], l: Leg): number {
  const { road, miles: mi } = near[l.i];
  return Math.max(time(t, inAt(l), outAt(l)), (mi / (road.speed?.max || 55)) * 60);
}

/**
 * The quickest order and directions for these roads, and the minutes they add
 * to the fastest way. `vias`: how many stops of the person's own there are,
 * which stay in the order they gave, with the roads fitted in around them.
 */
export function bestPath(t: Times, near: TripRoad[], picks: number[], vias = 0): { legs: Leg[]; order: Step[]; added: number } {
  // The quickest way to have driven a set of the roads and be at the end of one of them, for every set.
  type Way = { min: number; order: Step[]; vias: number };
  const steps = picks.flatMap((i): Leg[] => [{ i, reversed: false }, { i, reversed: true }]);
  const end = (order: Step[]) => {
    const s = order[order.length - 1];
    return !s ? 0 : isVia(s) ? viaAt(near, s.via) : outAt(s);
  };
  const plain = Array.from({ length: vias }, (_, via): Step => ({ via }));
  const straight = [...plain, null].reduce((sum, s, n) => sum + time(t, n ? viaAt(near, n - 1) : 0, s ? viaAt(near, n) : 1), 0);
  if (!picks.length) return { legs: [], order: plain, added: 0 };
  let ways = new Map<string, Way>([["", { min: 0, order: [], vias: 0 }]]);
  for (let n = 0; n < picks.length + vias; n++) {
    const next = new Map<string, Way>();
    const keep = (w: Way, key: string) => {
      if (w.min < (next.get(key)?.min ?? Infinity)) next.set(key, w);
    };
    for (const w of ways.values()) {
      const at = end(w.order);
      const done = w.order.flatMap((x) => (isVia(x) ? [] : [x.i]));
      if (w.vias < vias) {
        keep({ min: w.min + time(t, at, viaAt(near, w.vias)), order: [...w.order, { via: w.vias }], vias: w.vias + 1 }, `${[...done].sort((a, b) => a - b).join(",")}:v${w.vias}`);
      }
      for (const l of steps) {
        if (done.includes(l.i)) continue;
        keep({ min: w.min + time(t, at, inAt(l)) + along(t, near, l), order: [...w.order, l], vias: w.vias },
          `${[...done, l.i].sort((a, b) => a - b).join(",")}:${w.vias}:${l.i}${l.reversed ? "r" : ""}`);
      }
    }
    ways = next;
  }
  let best = { order: plain, added: Infinity };
  for (const w of ways.values()) {
    const added = w.min + time(t, end(w.order), 1) - straight;
    if (added < best.added) best = { order: w.order, added };
  }
  return { ...best, legs: best.order.filter((s): s is Leg => !isVia(s)) };
}

export interface Detour {
  i: number;
  /** Minutes it adds on its own. */
  added: number;
  /** Worth its minutes, so it can be in the trip we start them with. The rest fit the time and are theirs to add. */
  pick: boolean;
}

/**
 * The most minutes a road is worth before it's picked for someone: about one for each good mile at
 * a middling score, more for a great road, and up to four times that for someone
 * with more than half an hour to spare (plan 154).
 */
const mostMinutes = (r: TripRoad, extra: number, least = 1) => (3 + r.worth / 10) * Math.max(least, Math.min(4, extra / 30));
/** Where fewer than this are worth it, the next best make up the number, at the minutes an hour to spare would allow. */
const AT_LEAST = 3;

/**
 * Every good road that fits in the time on its own (plan 156), the ones worth
 * it first and each part best value first. Then the lesser ones that add almost
 * nothing (plan 155).
 */
export function detours(t: Times, near: TripRoad[], extra: number, vias = 0): Detour[] {
  const value = (d: Omit<Detour, "pick">) => near[d.i].worth / (Math.max(d.added, 0) + ease(extra, 6));
  const all = near
    .map((_, i) => ({ i, added: bestPath(t, near, [i], vias).added }))
    .filter((d) => d.added <= extra)
    .sort((a, b) => value(b) - value(a));
  const good = all.filter((d) => !lesser(near[d.i]));
  const within = (least: number) => good.filter((d) => d.added <= mostMinutes(near[d.i], extra, least));
  let picks = within(1);
  if (picks.length < AT_LEAST) picks = within(2).slice(0, AT_LEAST);
  // Nothing worth it: the best there is, unless that's most of an hour for a mile or two.
  if (!picks.length) picks = within(3).slice(0, 1);
  const less = all.filter((d) => lesser(near[d.i]) && d.added <= mostForScore(near[d.i].road.scores.overall));
  return [
    ...picks.map((d) => ({ ...d, pick: true })),
    ...good.filter((d) => !picks.includes(d)).map((d) => ({ ...d, pick: false })),
    ...less.slice(0, LESSER_LISTED).map((d) => ({ ...d, pick: true })),
  ];
}

/**
 * The most good road for the time: one road at a time, the best value for the
 * minutes each adds to the trip so far. Then what's left is filled: lesser roads,
 * and ones that weren't worth it alone but are now the trip goes that way
 * (the next piece of the same back road, plan 156).
 */
export function bestMix(t: Times, near: TripRoad[], from: Detour[], extra: number, vias = 0): number[] {
  const picks: number[] = [];
  let added = 0;
  let filling = false;
  while (picks.length < maxPicks(vias)) {
    let best: { i: number; value: number; added: number } | null = null;
    for (const { i, pick } of from) {
      if (picks.includes(i) || (!filling && (!pick || lesser(near[i])))) continue;
      const all = bestPath(t, near, [...picks, i], vias).added;
      const most = lesser(near[i]) ? mostForScore(near[i].road.scores.overall) : pick ? Infinity : picks.length ? mostMinutes(near[i], extra) : 0;
      if (all > extra || all - added > most) continue;
      const value = near[i].worth / (Math.max(all - added, 0) + ease(extra, 4));
      if (!best || value > best.value) best = { i, value, added: all };
    }
    if (!best) {
      if (filling) break;
      filling = true;
      continue;
    }
    picks.push(best.i);
    added = best.added;
  }
  return picks;
}

/** The ones to list: every road in the trip we start them with, and the first ten or so in all. */
export function listed(near: TripRoad[], all: Detour[], mix: number[], most = 10): Detour[] {
  let room = most - all.filter((d) => mix.includes(d.i) && !lesser(near[d.i])).length;
  return all.filter((d) => mix.includes(d.i) || lesser(near[d.i]) || room-- > 0);
}

/**
 * The stops for a trip, in order: one just past the turn onto each road, so the
 * maps app has to take it (plan 120). `hold`: roads the route left early that
 * way, which get a second stop just before their far end. `vias`: where the
 * person's own stops are.
 */
export function tripStops(near: TripRoad[], order: Step[], hold: Set<string>, vias: LL[] = []): LL[] {
  return order.flatMap((s) => {
    if (isVia(s)) return [vias[s.via]];
    const { i, reversed } = s;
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
