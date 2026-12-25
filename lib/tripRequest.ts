import { haversineMi } from "./roads";
import { MAX_ROADS } from "./trip";

type LL = [number, number];

/** Two towns farther apart than this (in a straight line) would take too many road files and too long. */
export const MAX_TRIP_MILES = 500;

/** Points in one route: a day route's roads and the stops between them. The service takes 50. */
const MAX_POINTS = 50;
/** Spots to route around in one ask (lib/betweenRoads.ts sends up to this many). */
const MAX_AVOID = 250;

export type TripRequest = { kind: "route" | "table"; points: LL[]; avoid?: LL[] };

function places(list: unknown[]): LL[] | null {
  const out: LL[] = [];
  for (const p of list) {
    if (!Array.isArray(p) || p.length !== 2) return null;
    const [x, y] = p as unknown[];
    if (typeof x !== "number" || typeof y !== "number" || !(x >= -180 && x <= -65 && y >= 17 && y <= 72)) return null;
    out.push([Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]);
  }
  return out;
}

/** What the page may ask the routing service for (plan 121), checked: points in the US, and no more of them than a trip has. Null for anything else. */
export function tripRequest(body: unknown): TripRequest | null {
  const { kind, points, avoid } = (body ?? {}) as { kind?: unknown; points?: unknown; avoid?: unknown };
  if ((kind !== "route" && kind !== "table") || !Array.isArray(points)) return null;
  if (points.length < 2 || points.length > (kind === "route" ? MAX_POINTS : 2 + MAX_ROADS * 2)) return null;
  const out = places(points);
  if (!out) return null;
  // Everything within a trip's reach of its start.
  if (out.some((p) => haversineMi(out[0], p) > MAX_TRIP_MILES + 100)) return null;
  if (avoid === undefined) return { kind, points: out };
  if (kind !== "route" || !Array.isArray(avoid) || !avoid.length || avoid.length > MAX_AVOID) return null;
  const around = places(avoid);
  return around && { kind, points: out, avoid: around };
}
