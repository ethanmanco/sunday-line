import { looksGravel } from "./bounties";
import type { LoadedRoad, Road, Scores } from "./types";

export type View = "drivers" | "scenic" | "gravel" | "bounties" | "all";
/** False when nobody measured or checked the pavement (plan 14.2). */
export const pavementKnown = (s: Scores): boolean => s.pavement_known !== 0;

/** What unmeasured pavement counts as in Overall, never raising it (plan 75). Null: data from before that, which left it out. */
export const unmeasuredAt = (ow: Record<string, unknown>): number | null => (Array.isArray(ow.unmeasured_pavement) ? ow.unmeasured_pavement[0] : null);
/** "62", or "not measured". */
export const pavementText = (s: Scores): string => (pavementKnown(s) ? String(s.pavement) : "not measured");

export type SortKey = "overall" | "twisty" | "sweepers" | "speed" | "pavement" | "scenic" | "elevation" | "traffic" | "length" | "distance";
export type Bounds = [number, number, number, number]; // west, south, east, north

export interface Filters {
  view: View;
  sort: SortKey;
  maxMiles: number | null; // distance from the origin; null = any
  minMiles: number;
  inView: boolean;
}

export const DEFAULT_FILTERS: Filters = { view: "drivers", sort: "overall", maxMiles: null, minMiles: 0, inView: true };

export const VIEWS: { key: View; label: string; hint: string }[] = [
  { key: "drivers", label: "Driver's roads", hint: "Paved, mostly 30 mph or more, not inside parks" },
  { key: "scenic", label: "Scenic", hint: "Mountains, coast, forest, desert, and water at any speed, Scenic 50 and up" },
  { key: "gravel", label: "Gravel", hint: "Gravel and dirt roads for rally fans" },
  { key: "bounties", label: "Bounties", hint: "Roads that need a check. A confirmed answer earns rep" },
  { key: "all", label: "All", hint: "Every candidate, with the reason it left the main list" },
];

export const SORTS: { key: SortKey; label: string }[] = [
  { key: "overall", label: "Overall" },
  { key: "twisty", label: "Twisty" },
  { key: "sweepers", label: "Sweepers" },
  { key: "speed", label: "Speed" },
  { key: "pavement", label: "Pavement" },
  { key: "scenic", label: "Scenic" },
  { key: "elevation", label: "Elevation" },
  { key: "traffic", label: "Low traffic" },
  { key: "length", label: "Length" },
  { key: "distance", label: "Distance" },
];

/** The score that colors the map and the badge in each view. */
export function badgeKey(view: View): "overall" | "scenic" | "twisty" {
  if (view === "scenic") return "scenic";
  if (view === "gravel") return "twisty";
  return "overall";
}

export function defaultSort(view: View): SortKey {
  return badgeKey(view);
}

const NOT_SCENIC = /neighborhood|off-road|motor/;
/** Below this Scenic score a road doesn't look scenic, so the Scenic list leaves it out (11.46). */
export const MIN_SCENIC = 50;

export function inView(r: Road, view: View): boolean {
  switch (view) {
    case "drivers":
      return r.category === "drivers";
    case "gravel":
      return r.category === "gravel";
    case "bounties":
      return r.category === "unsure";
    case "scenic":
      return r.category !== "gravel" && r.category !== "unsure" && r.scores.scenic >= MIN_SCENIC && !r.excluded.some((e) => NOT_SCENIC.test(e));
    default:
      return true;
  }
}

const R_MI = 3958.8;

export function haversineMi(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R_MI * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Miles from a point to the nearest end of the road. */
export function distanceMi(r: Road, origin: [number, number]): number {
  return Math.min(haversineMi(origin, r.start), haversineMi(origin, r.end));
}

export function intersects(b: Road["bbox"], v: Bounds): boolean {
  return b[0] <= v[2] && b[2] >= v[0] && b[1] <= v[3] && b[3] >= v[1];
}

export function lengthMi(r: Pick<Road, "length_m">): number {
  return r.length_m / 1609.344;
}

/** Under 3 km (1.9 mi): only on the driver's list, and after the longer roads there (plan 76). */
export const SHORT_M = 3000;
export const isShort = (r: Pick<Road, "length_m">): boolean => r.length_m < SHORT_M;
/** The sorts where short roads go after the longer ones. */
export const shortLast = (sort: Filters["sort"]): boolean => sort !== "distance" && sort !== "length";

/**
 * How much a road is long, flowing curves (plan 110): a high speed limit, few
 * interruptions, and bends that are there but not tight. Twisty 45 to 60 is the
 * sweet spot; straighter falls off fast, tighter slowly. Under 10 miles it loses
 * up to a fifth. Only orders the list: it isn't a score anyone sees.
 */
export function sweeper(r: Pick<Road, "scores" | "length_m">): number {
  const { twisty, speed, flow } = r.scores;
  const bends = twisty < 45 ? Math.max(0, (twisty - 15) / 30) : twisty <= 60 ? 1 : Math.max(0.3, 1 - ((twisty - 60) / 40) * 0.7);
  return speed * flow * bends * (0.8 + 0.2 * Math.min(1, lengthMi(r) / 10));
}

type Counted = { traffic?: number | null; pavement?: { traffic_aadt: number | null } };

/** Vehicles a day, or null when nobody counted. The map's small squares carry it on its own, a full road with its pavement. */
export const trafficCount = (r: Counted): number | null => r.traffic ?? r.pavement?.traffic_aadt ?? null;

/** "434", "2,300", "12k", or "?" with no count. */
export function trafficShort(n: number | null): string {
  if (n === null) return "?";
  return n < 9950 ? n.toLocaleString("en-US") : `${Math.round(n / 1000)}k`;
}

/**
 * Vehicles a day where each step of the Low traffic list ends (plan 174). By the
 * bare count, dull roads with 20 a day came before great ones with 200, and on
 * the road those feel the same. So it goes by step, best roads first in each.
 */
const TRAFFIC_STEPS = [500, 1000, 2000, 4000, 8000];

/** What the list is ordered by, lowest first. Not for "distance", which needs a place to measure from. */
export function sortKey(r: Pick<Road, "scores" | "length_m"> & Counted, sort: Exclude<SortKey, "distance">, view: View = "drivers"): number {
  switch (sort) {
    case "traffic": {
      const n = trafficCount(r);
      const step = n === null ? TRAFFIC_STEPS.length + 1 : TRAFFIC_STEPS.filter((s) => n >= s).length;
      return step * 1000 - r.scores[badgeKey(view)]; // no count goes last
    }
    case "length":
      return -r.length_m;
    case "sweepers":
      return -sweeper(r);
    case "pavement":
      return pavementKnown(r.scores) ? -r.scores.pavement : 1; // not measured goes after measured
    default:
      return -r.scores[sort];
  }
}

export function applyFilters<T extends Road>(roads: T[], f: Filters, origin: [number, number], bounds: Bounds | null): T[] {
  const dist = new Map<string, number>();
  const d = (r: T) => {
    let v = dist.get(r.id);
    if (v === undefined) {
      v = distanceMi(r, origin);
      dist.set(r.id, v);
    }
    return v;
  };
  const out = roads.filter(
    (r) =>
      inView(r, f.view) &&
      lengthMi(r) >= f.minMiles &&
      (f.maxMiles === null || d(r) <= f.maxMiles) &&
      (!f.inView || !bounds || intersects(r.bbox, bounds)),
  );
  const key = (r: T): number => (f.sort === "distance" ? d(r) : sortKey(r, f.sort, f.view));
  // Bounties: roads that are probably gravel go last (12.7, plan 20).
  // Short roads go after the full-length ones when sorting by a score (plan 76).
  const last = (r: T): number => (f.view === "bounties" && looksGravel(r) ? 2 : 0) + (shortLast(f.sort) && isShort(r) ? 1 : 0);
  return out.sort((a, b) => last(a) - last(b) || key(a) - key(b) || b.scores.overall - a.scores.overall);
}

// Color ramp for scores: dim violet (low) to bright amber (high). It also runs
// dark to light, so it still reads with common color blindness, and the number
// is always shown next to the color.
export const RAMP: [number, string][] = [
  [35, "#4b2c86"],
  [50, "#9a3290"],
  [60, "#d4466a"],
  [70, "#f27d3b"],
  [80, "#fbd44c"],
];

export function scoreColor(v: number): string {
  const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  if (v <= RAMP[0][0]) return RAMP[0][1];
  for (let i = 1; i < RAMP.length; i++) {
    const [b, cb] = RAMP[i];
    if (v <= b) {
      const [a, ca] = RAMP[i - 1];
      const t = (v - a) / (b - a);
      const x = hex(ca);
      const y = hex(cb);
      return `rgb(${x.map((c, k) => Math.round(c + (y[k] - c) * t)).join(",")})`;
    }
  }
  return RAMP[RAMP.length - 1][1];
}

/** Text color that stays readable on top of scoreColor(v). */
export function scoreInk(v: number): string {
  return v >= 62 ? "#15120c" : "#ffffff";
}

export function lengthText(r: Pick<Road, "length_m">, units: "imperial" | "metric"): string {
  return units === "imperial" ? `${lengthMi(r).toFixed(1)} mi` : `${(r.length_m / 1000).toFixed(1)} km`;
}

export function milesText(mi: number): string {
  return mi < 10 ? `${mi.toFixed(1)} mi` : `${Math.round(mi)} mi`;
}

/** Which way each end of the road lies, like "west end" and "east end". */
export function endNames(r: Road): [string, string] {
  const [x1, y1] = r.start;
  const [x2, y2] = r.end;
  const dx = (x2 - x1) * Math.cos(((y1 + y2) / 2) * (Math.PI / 180));
  const dy = y2 - y1;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? ["west end", "east end"] : ["east end", "west end"];
  return dy >= 0 ? ["south end", "north end"] : ["north end", "south end"];
}

export function directionsLinks(p: [number, number]) {
  const ll = `${p[1]},${p[0]}`;
  return [
    { label: "Google Maps", href: `https://www.google.com/maps/dir/?api=1&destination=${ll}` },
    { label: "Apple Maps", href: `https://maps.apple.com/?daddr=${ll}` },
    { label: "Waze", href: `https://waze.com/ul?ll=${ll}&navigate=yes` },
  ];
}

export function streetViewLink(p: [number, number]): string {
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p[1]},${p[0]}`;
}

export function midpoint(r: LoadedRoad): [number, number] {
  return r.coords[Math.floor(r.coords.length / 2)];
}

export const STATUS_LABEL: Record<Road["status"], string> = {
  candidate: "Candidate",
  community_submitted: "Community submitted",
  verified: "Verified",
  flagged: "Flagged: not worth it",
  retired: "Retired",
};

/** Short speed limit text for list rows. Says "estimated" when it is. */
export function speedShort(r: Pick<Road, "speed">): string {
  const { min, max, units, source } = r.speed;
  if (min === null || max === null) return "speed limit unknown";
  const v = min === max ? `${min} ${units}` : `${min} to ${max} ${units}`;
  switch (source) {
    case "posted":
      return `${v} posted`;
    case "state_default":
      return `${v} state default`;
    case "estimated":
      return `about ${v}, estimated`;
    default:
      return `${v}, partly estimated`;
  }
}

/** The same, short enough for one line of the map's list (plan 82). An estimate still says so. */
export function speedRow(r: Road): string {
  const { min, max, units, source } = r.speed;
  if (min === null || max === null) return "limit unknown";
  const v = min === max ? `${min} ${units}` : `${min}\u2013${max} ${units}`;
  switch (source) {
    case "posted":
      return `${v} posted`;
    case "state_default":
      return `${v} state default`;
    case "estimated":
      return `est. ${v}`;
    default:
      return `${v}, partly est.`;
  }
}

export function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}
