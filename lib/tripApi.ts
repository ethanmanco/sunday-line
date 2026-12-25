/** The site's own routing address (app/api/trip), which passes points on to openrouteservice without saying who asked. */
import { decodePolyline } from "./polyline";

type LL = [number, number];

export type TripError = "far" | "off" | "busy" | "limit" | "no-way" | "failed";
export class TripFailed extends Error {
  constructor(public why: TripError) {
    super(why);
  }
}

export async function askTrip<T>(body: { kind: "route" | "table"; points: LL[]; avoid?: LL[] }, signal: AbortSignal): Promise<T> {
  const res = await fetch("/api/trip", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (res.ok) return (await res.json()) as T;
  const why = ((await res.json().catch(() => null)) as { error?: TripError } | null)?.error;
  throw new TripFailed(why && ["off", "busy", "limit", "no-way"].includes(why) ? why : "failed");
}

export interface Way {
  line: LL[];
  minutes: number;
  miles: number;
  /** Where in the line each of the points is. */
  at: number[];
}
/** The fastest way through these points, and around the spots in `avoid`. */
export async function route(points: LL[], signal: AbortSignal, avoid?: LL[]): Promise<Way> {
  const w = await askTrip<Omit<Way, "line"> & { line: string }>({ kind: "route", points, ...(avoid?.length ? { avoid } : {}) }, signal);
  return { ...w, line: decodePolyline(w.line) as LL[] };
}
