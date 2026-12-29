/** Roads picked as places on a trip (plan 151): a stop or destination that's a road is driven end to end. */
import { pastTurn } from "./roadDirections";
import { haversineMi } from "./roads";
import type { Times } from "./trip";

type LL = [number, number];

/** A place on a trip: a point, or a road's whole line. */
export interface Spot {
  point: LL;
  line?: LL[];
}

export interface TripPoints {
  from: LL;
  vias: LL[];
  to: LL;
  /** Points in the table (see tablePoints: 0 is the start, 1 the end, stops last) that are a road's two ends, driven one right after the other. `via` counts among the stops; the second is the next stop, or the trip's end. */
  roads: { via: number; end: boolean }[];
}

/**
 * The points to drive through. A road in between, or at the end, gets one just
 * past the turn onto it and one at its far end, in whichever direction makes
 * the trip shorter. A trip starting on a road starts at the handier end.
 */
export function tripPoints(places: Spot[]): TripPoints {
  const last = places.length - 1;
  const ways = places.map(({ point, line }, i): LL[][] => {
    if (!line || line.length < 2) return [[point]];
    const ends = [pastTurn(line, 0), pastTurn(line, 1)];
    if (!i) return ends.map((p) => [p]);
    return i === last ? [[ends[0], line[line.length - 1]], [ends[1], line[0]]] : [ends, [ends[1], ends[0]]];
  });
  // The shortest way through, one place at a time: only the way the last one was driven matters.
  let best = ways[0].map((pts) => ({ miles: 0, way: [pts] }));
  for (const options of ways.slice(1)) {
    best = options.map((pts) => best
      .map((b) => ({ miles: b.miles + haversineMi(b.way[b.way.length - 1].at(-1)!, pts[0]), way: [...b.way, pts] }))
      .reduce((a, b) => (b.miles < a.miles ? b : a)));
  }
  const { way } = best.reduce((a, b) => (b.miles < a.miles ? b : a));
  const flat = way.flat();
  const roads: TripPoints["roads"] = [];
  let at = 0;
  way.forEach((pts, i) => {
    if (pts.length === 2) roads.push({ via: at - 1, end: i === last });
    at += pts.length;
  });
  return { from: flat[0], vias: flat.slice(1, -1), to: flat[flat.length - 1], roads };
}

/** The table with a picked road's two ends tied together, so no other road is fitted in halfway along it. */
export function keepWhole(t: Times, roads: TripPoints["roads"], vias: number): Times {
  if (!roads.length) return t;
  const first = t.length - vias;
  const out = t.map((row) => [...row]);
  for (const { via, end } of roads) {
    const a = first + via, b = end ? 1 : a + 1;
    for (let i = 0; i < out.length; i++) {
      if (i !== b) out[a][i] = null;
      if (i !== a) out[i][b] = null;
    }
  }
  return out;
}
