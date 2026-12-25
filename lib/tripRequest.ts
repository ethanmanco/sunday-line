import { haversineMi } from "./roads";
import { MAX_PICKS, MAX_ROADS } from "./trip";

type LL = [number, number];

/** Two towns farther apart than this (in a straight line) would take too many road files and too long. */
export const MAX_TRIP_MILES = 500;

export type TripRequest = { kind: "route" | "table"; points: LL[] };

/** What the page may ask the routing service for (plan 121), checked: points in the US, and no more of them than a trip has. Null for anything else. */
export function tripRequest(body: unknown): TripRequest | null {
  const { kind, points } = (body ?? {}) as { kind?: unknown; points?: unknown };
  if ((kind !== "route" && kind !== "table") || !Array.isArray(points)) return null;
  if (points.length < 2 || points.length > (kind === "route" ? 2 + MAX_PICKS * 2 : 2 + MAX_ROADS * 2)) return null;
  const out: LL[] = [];
  for (const p of points) {
    if (!Array.isArray(p) || p.length !== 2) return null;
    const [x, y] = p as unknown[];
    if (typeof x !== "number" || typeof y !== "number" || !(x >= -180 && x <= -65 && y >= 17 && y <= 72)) return null;
    out.push([Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]);
  }
  // Everything within a trip's reach of its start.
  if (out.some((p) => haversineMi(out[0], p) > MAX_TRIP_MILES + 100)) return null;
  return { kind, points: out };
}
