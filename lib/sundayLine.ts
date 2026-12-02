// This Sunday's line (12.0): each week, three or four good driver's roads
// close together, picked for a square of the map (the same 1 degree squares
// the road data comes in). Everyone looking at the same square gets the same
// line, so "I'm in" means the same drive. Picked on the device from the
// public road data; nothing about where someone is gets stored.

import { bestOrder, stopFor, type RouteStop } from "./dayRoute";
import { haversineMi } from "./roads";
import type { LoadedRoad } from "./types";

type LL = [number, number];

/** How many places take turns starting the line, at least SEED_APART_MI from each other. */
const SEEDS = 12;
const SEED_APART_MI = 20;
/** A next road has to start within this of the roads already in the line. */
const NEAR_MI = 15;
const MAX_ROADS = 6;
/** Stop adding roads once the roads themselves add up to this. */
const ENOUGH_MI = 40;
const MIN_ROAD_MI = 3;
/** A line shorter than this is passed over for another, if the area has one. */
const REAL_DRIVE_MI = 15;

const DAY = 86400000;

/** This Sunday as YYYY-MM-DD on the device's calendar: today on a Sunday, else the next one. */
export function thisSunday(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** When a meet from the line starts (13.11): 9 AM that Sunday, or a couple of hours from now if that's too soon. */
export function meetStart(sunday: string, now = new Date()): Date {
  const at = new Date(`${sunday}T09:00:00`);
  if (at.getTime() > now.getTime() + 60 * 60000) return at;
  const next = new Date(now);
  next.setMinutes(0, 0, 0);
  next.setHours(next.getHours() + 2);
  return next;
}

/** Weeks since the first Sunday of 2026: which seed's turn it is. */
export function weekNumber(sunday: string): number {
  return Math.round((Date.parse(`${sunday}T12:00:00Z`) - Date.parse("2026-01-04T12:00:00Z")) / (7 * DAY));
}

export function sundayLabel(sunday: string): string {
  return new Date(`${sunday}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

/** The square a point is in, the same keys as the road data ("32_-94"). */
export function areaFor(p: LL): string {
  return `${Math.floor(p[1])}_${Math.floor(p[0])}`;
}

export const isArea = (s: string | null | undefined): s is string => /^-?\d{1,2}_-?\d{1,3}$/.test(s ?? "");

/** Zoomed out past this many degrees across, "here" isn't a place to drive. */
export function isClose(b: readonly number[]): boolean {
  return b[2] - b[0] <= 4 && b[3] - b[1] <= 8;
}

/** Where the Saturday reminder opens, picked by the person. On this device only. */
const AREA_KEY = "sl-sunday-area";
export function savedSundayArea(): string | null {
  try {
    const s = localStorage.getItem(AREA_KEY);
    return isArea(s) ? s : null;
  } catch {
    return null;
  }
}
export function saveSundayArea(area: string | null) {
  try {
    if (area) localStorage.setItem(AREA_KEY, area);
    else localStorage.removeItem(AREA_KEY);
  } catch {
    // Storage blocked: the page asks for a place instead.
  }
}

export function areaCenter(area: string): LL {
  const [lat, lon] = area.split("_").map(Number);
  return [lon + 0.5, lat + 0.5];
}

/** The 3 by 3 squares around an area, the area first. */
export function areaAndNeighbors(area: string): string[] {
  const [lat, lon] = area.split("_").map(Number);
  const out = [area];
  for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) if (dx || dy) out.push(`${lat + dy}_${lon + dx}`);
  return out;
}

const usable = (r: LoadedRoad) =>
  r.category === "drivers" && r.status !== "retired" && r.status !== "flagged" && r.length_m / 1609.344 >= MIN_ROAD_MI
  // Some names say so: "Grand Canyon Highway [CLOSED IN WINTER]".
  && !/closed/i.test(r.name);

const ends = (r: LoadedRoad): LL[] => [r.start, r.end];
const gap = (a: LoadedRoad, b: LoadedRoad) => Math.min(...ends(a).flatMap((p) => ends(b).map((q) => haversineMi(p, q))));

/** The week of Nov 29, 2026: lines are worked out in order from here. */
const FIRST_WEEK = 47;

/** One week's roads from a pool sorted best first. */
function lineFor<T extends LoadedRoad>(pool: T[], week: number): T[] {
  const seeds: T[] = [];
  for (const r of pool) {
    if (seeds.length >= SEEDS) break;
    if (seeds.every((x) => haversineMi(x.start, r.start) >= SEED_APART_MI)) seeds.push(r);
  }
  // This week's turn, or the next seed along whose line is a real drive; else the longest there is.
  const n = seeds.length;
  let longest: T[] = [];
  let most = -1;
  for (let k = 0; k < n; k++) {
    const line = grow(pool, seeds[(((week + k) % n) + n) % n]);
    const miles = line.reduce((a, r) => a + r.length_m / 1609.344, 0);
    if (miles >= REAL_DRIVE_MI) return line;
    if (miles > most) [longest, most] = [line, miles];
  }
  return longest;
}

function grow<T extends LoadedRoad>(pool: T[], seed: T): T[] {
  const line = [seed];
  let miles = seed.length_m / 1609.344;
  while (line.length < MAX_ROADS && miles < ENOUGH_MI) {
    // The best road nearby, less two points for each mile to reach it.
    let next: T | null = null;
    let best = -Infinity;
    for (const r of pool) {
      if (line.includes(r)) continue;
      const d = Math.min(...line.map((x) => gap(x, r)));
      const v = worth(r) - 2 * d;
      if (d <= NEAR_MI && v > best) [next, best] = [r, v];
    }
    if (!next) break;
    line.push(next);
    miles += next.length_m / 1609.344;
  }
  return line;
}

export interface SundayLine {
  sunday: string;
  area: string;
  stops: RouteStop[];
  /** Where it is, from the roads ("near Minden, Louisiana"). */
  place: string | null;
}

/** Enough roads in the area itself to pick from, or the neighbors are needed too. */
export const ENOUGH_IN_AREA = 8;
export function countUsable(roads: LoadedRoad[]): number {
  return roads.filter(usable).length;
}

/** Good and long enough to be worth the drive: the score, docked for roads under about 8 miles. */
const worth = (r: LoadedRoad) => r.scores.overall * Math.sqrt(Math.min(1, r.length_m / 1609.344 / 8));

/** The first name only: some places carry two ("Cherokee;ᏣᎳᎩ"). */
const firstName = (s: string) => s.split(";")[0].trim();

/**
 * The line for an area and a Sunday, from the roads loaded around it. Up to
 * twelve good roads spread across the area (within about 45 miles of its
 * middle, at least 20 miles apart) take turns starting it, week by week; then
 * the best roads within 15 miles of the line join, up to six roads or about
 * 40 miles of them. The roads in the line shown last week sit out, so the lines
 * are worked out in order from the first week. Null if the area has no
 * driver's roads.
 */
export function pickLine(roads: (LoadedRoad & { cell?: string })[], area: string, sunday: string): SundayLine | null {
  const center = areaCenter(area);
  const seen = new Set<string>();
  const all = roads
    .filter((r) => usable(r) && !seen.has(r.id) && (seen.add(r.id), true))
    .filter((r) => Math.min(haversineMi(center, r.start), haversineMi(center, r.end)) <= 45)
    .sort((a, b) => worth(b) - worth(a) || a.id.localeCompare(b.id));
  if (!all.length) return null;

  const target = weekNumber(sunday);
  let line: typeof all = [];
  for (let week = Math.min(FIRST_WEEK, target); week <= target; week++) {
    const used = new Set(line);
    const rest = all.filter((r) => !used.has(r));
    line = lineFor(rest.length ? rest : all, week);
  }
  const stops = bestOrder(line.map(stopFor), line[0].start);
  const near = new Map<string, number>();
  for (const r of line) {
    if (!r.near) continue;
    const k = `${firstName(r.near)}${r.state ? `, ${r.state}` : ""}`;
    near.set(k, (near.get(k) ?? 0) + r.length_m);
  }
  const place = [...near.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return { sunday, area, stops, place };
}

export function shiftSunday(sunday: string, days: number): string {
  const d = new Date(`${sunday}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
