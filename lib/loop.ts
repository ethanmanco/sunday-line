/**
 * Just out for a drive (plan 180): no destination, only the time there is and how
 * far out to go, and a loop of the best roads that ends back where it began.
 *
 * It uses the trip planner's table of driving times (lib/trip.ts) with home at
 * both ends, so a loop is the same kind of trip to everything after this.
 */
import type { RoadOnMap } from "./roadData";
import { cellKey } from "./roadData";
import { haversineMi } from "./roads";
import { maxRoads, mileWorth, MIN_MILES, type Detour, type Leg, type Step, type Times, type TripRoad } from "./trip";

type LL = [number, number];

/** What was asked for: minutes in all, and miles from home. */
export interface LoopAsk { total: number; out: number }

/** Roads in one loop: Google Maps takes nine stops with your own, and a road needs one, now and then two. */
export const loopPicks = (vias: number) => Math.min(6, 9 - vias);

/** How far out it's worth looking: no farther than half the time gets you, whatever was asked for. */
export const loopReach = ({ total, out }: LoopAsk) => Math.min(out, (total / 60) * 25);

/** The one-degree squares within this many miles of home. */
export function squaresAround([x, y]: LL, far: number): string[] {
  const dy = far / 69, dx = dy / Math.cos((y * Math.PI) / 180);
  const keys: string[] = [];
  for (let la = Math.floor(y - dy); la <= Math.floor(y + dy); la++) for (let lo = Math.floor(x - dx); lo <= Math.floor(x + dx); lo++) keys.push(cellKey(la + 0.5, lo + 0.5));
  return keys;
}

/** A road has to score this to be in a loop: with nowhere to be, there's no reason to drive a dull one. */
const LEAST_SCORE = 45;

/** Which way a road is from home, in eighths of the compass. */
const side = (home: LL, r: TripRoad) => {
  const [a, b] = [r.road.start, r.road.end];
  return Math.floor(((Math.atan2((a[1] + b[1]) / 2 - home[1], (a[0] + b[0]) / 2 - home[0]) + Math.PI) / (2 * Math.PI)) * 7.999);
};

/**
 * The roads to choose a loop from, a table's worth: the best for the drive out
 * to them, half of them taken from each side of home in turn, so there's a way
 * out and another way back.
 */
export function roadsAround(roads: RoadOnMap[], home: LL, far: number, vias = 0): TripRoad[] {
  const seen = new Set<string>();
  const all: { r: TripRoad; rank: number }[] = [];
  for (const road of roads) {
    const mi = road.length_m / 1609.344;
    if (seen.has(road.id) || road.category !== "drivers" || /^I[- ]?\d/.test(road.ref ?? road.name) || road.excluded.length || road.scores.overall < LEAST_SCORE || mi < MIN_MILES || road.coords.length < 2) continue;
    seen.add(road.id);
    const a = haversineMi(home, road.start as LL), b = haversineMi(home, road.end as LL);
    if (Math.max(a, b) > far) continue;
    const worth = mileWorth(road.scores.overall) * mi;
    // The drive out and back is shared with the loop's other roads.
    all.push({ r: { road, miles: mi, worth }, rank: worth / (mi * 1.3 + Math.min(a, b) * 0.7 + 10) });
  }
  all.sort((x, y) => y.rank - x.rank);
  const room = maxRoads(vias);
  const out = all.slice(0, Math.ceil(room / 2)).map((x) => x.r);
  const sides = Array.from({ length: 8 }, (_, s) => all.slice(out.length).map((x) => x.r).filter((r) => side(home, r) === s));
  for (let n = 0; out.length < room && sides.some((s) => s[n]); n++) out.push(...sides.flatMap((s) => (s[n] ? [s[n]] : [])).slice(0, room - out.length));
  return out;
}

/** What a minute of driving home the way you came takes off a loop, in the worth of its roads. */
const SAME_WAY = 8;
/** And in minutes, when only the order is being chosen. */
const SAME_WAY_MINUTES = 0.5;

interface Way { minutes: number; same: number }

/** Times and ends of a set of steps. Points in the table are as in tablePoints: home is 0 and 1. */
function measure(t: Times, near: TripRoad[]) {
  const time = (a: number, b: number) => t[a]?.[b] ?? Infinity;
  const inAt = (s: Step) => ("via" in s ? 2 + near.length * 2 + s.via : 2 + s.i * 2 + (s.reversed ? 1 : 0));
  const outAt = (s: Step) => ("via" in s ? inAt(s) : 2 + s.i * 2 + (s.reversed ? 0 : 1));
  // A faster way between a road's ends isn't driving it (see trip.ts).
  const own = (s: Step) => ("via" in s ? 0 : Math.max(time(inAt(s), outAt(s)), (near[s.i].miles / (near[s.i].road.speed?.max || 55)) * 60));
  return (order: Step[]): Way => {
    if (!order.length) return { minutes: 0, same: 0 };
    let sum = 0;
    let at = 0;
    for (const s of order) {
      sum += time(at, inAt(s)) + own(s);
      at = outAt(s);
    }
    const first = time(0, inAt(order[0])), last = time(at, 1);
    // How much of the way out is the way home too: all of it when the loop comes back to where its first road began.
    const between = Math.min(time(at, inAt(order[0])), first + last);
    return { minutes: sum + last, same: Math.max(0, (first + last - between) / 2) };
  };
}

/** Every way to fit one more road into a loop. */
function* withRoad(order: Step[], i: number): Generator<Step[]> {
  for (let at = 0; at <= order.length; at++) for (const reversed of [false, true]) yield [...order.slice(0, at), { i, reversed }, ...order.slice(at)];
}
const stopsOnly = (vias: number): Step[] => Array.from({ length: vias }, (_, via) => ({ via }));

/** The order and directions for these roads: quick, and not home the way it came. */
export function loopPath(t: Times, near: TripRoad[], picks: number[], vias = 0): { legs: Leg[]; order: Step[]; minutes: number } {
  const of = measure(t, near);
  let best = { order: stopsOnly(vias), cost: picks.length ? Infinity : 0 };
  const go = (order: Step[], left: number[]) => {
    if (!left.length) {
      const w = of(order);
      const cost = w.minutes + w.same * SAME_WAY_MINUTES;
      if (cost < best.cost) best = { order, cost };
      return;
    }
    for (const i of left) {
      let next: Step[] | null = null;
      let least = Infinity;
      for (const o of withRoad(order, i)) {
        const w = of(o);
        const cost = w.minutes + w.same * SAME_WAY_MINUTES;
        if (cost < least) [next, least] = [o, cost];
      }
      if (next) go(next, left.filter((x) => x !== i));
    }
  };
  go(best.order, picks);
  return { order: best.order, legs: best.order.filter((s): s is Leg => "i" in s), minutes: of(best.order).minutes };
}

/** Minutes one more road adds to a loop, fitted in where it costs least. */
export function moreMinutes(t: Times, near: TripRoad[], order: Step[], i: number): number {
  const of = measure(t, near);
  let least = Infinity;
  for (const o of withRoad(order, i)) least = Math.min(least, of(o).minutes);
  return least - of(order).minutes;
}

/**
 * The best loop that fits in the time: started from each road in turn, adding the
 * road worth most for its minutes until nothing more fits. The road that gives
 * least for its time is last, so it's the first to go if the real drive runs over.
 */
export function bestLoop(t: Times, near: TripRoad[], total: number, vias = 0): number[] {
  const of = measure(t, near);
  const worthOf = (order: Step[], w: Way) => order.reduce((sum, s) => sum + ("i" in s ? near[s.i].worth : 0), 0) - w.same * SAME_WAY;
  let best = { order: [] as Step[], worth: -Infinity };
  for (let first = 0; first < near.length; first++) {
    let order = stopsOnly(vias);
    let now = { worth: 0, minutes: 0 };
    let picks = 0;
    const try1 = (i: number) => {
      let got: { order: Step[]; worth: number; minutes: number } | null = null;
      for (const o of withRoad(order, i)) {
        const w = of(o);
        if (w.minutes > total) continue;
        const worth = worthOf(o, w);
        if (!got || worth > got.worth) got = { order: o, worth, minutes: w.minutes };
      }
      return got;
    };
    for (let next = try1(first); next && picks < loopPicks(vias);) {
      ({ order } = next);
      now = next;
      picks++;
      next = null;
      let value = 0;
      for (let i = 0; i < near.length; i++) {
        if (order.some((s) => "i" in s && s.i === i)) continue;
        const g = try1(i);
        const v = g ? (g.worth - now.worth) / (Math.max(0, g.minutes - now.minutes) + 6) : 0;
        if (g && v > value) [next, value] = [g, v];
      }
    }
    if (picks && now.worth > best.worth) best = { order, worth: now.worth };
  }
  const all = of(best.order);
  const gives = (s: Leg) => {
    const rest = best.order.filter((x) => x !== s);
    return near[s.i].worth / (Math.max(0, all.minutes - of(rest).minutes) + 1);
  };
  return best.order.filter((s): s is Leg => "i" in s).sort((a, b) => gives(b) - gives(a)).map((s) => s.i);
}

/** The loop's roads and the next best to swap in, with the minutes each adds. */
export function loopList(t: Times, near: TripRoad[], mix: number[], total: number, vias = 0, most = 12): Detour[] {
  const { order } = loopPath(t, near, mix, vias);
  const alone = measure(t, near);
  const rest = near.map((_, i) => i).filter((i) => !mix.includes(i))
    // Reachable in the time at all, if the others went.
    .filter((i) => Math.min(alone([{ i, reversed: false }]).minutes, alone([{ i, reversed: true }]).minutes) <= total)
    .map((i) => ({ i, added: moreMinutes(t, near, order, i), pick: false }))
    .filter((d) => Number.isFinite(d.added))
    .sort((a, b) => near[b.i].worth / (b.added + 6) - near[a.i].worth / (a.added + 6));
  return [...mix.map((i) => ({ i, added: 0, pick: true })), ...rest.slice(0, Math.max(0, most - mix.length))];
}
