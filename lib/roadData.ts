// Road data for the whole country, loaded by area.
//
//   index.json             which 1-degree squares have roads
//   top.json               top 2 roads per square, light: whole-country view
//   top-gravel.json        the best gravel road per square, light: the same view in Gravel
//   top-bounties.json      the best two bounties per square, light: Bounties until squares load
//   blocks/<lat>_<lon>.json  top roads per square in a 5-degree block, light: region view
//   map/<lat>_<lon>.json     every road in a square, light but with its whole line: zoomed in
//   map/<lat>_<lon>-other.json  the roads left out of the usual lists, for Scenic, Gravel and All
//   far/<view>/<z>/<x>/<y>.pbf  every road's line, for the zoomed-out map (farRoads.ts)
//   cells/<lat>_<lon>.json   every road in a square, full: an opened road
//
// "Light" roads have enough for the map and list; the full road loads when
// someone opens it.

import { askLater } from "./askLater";
import { decodePolyline } from "./polyline";
import { getSupabase } from "./supabase";
import { unmeasuredAt, type Bounds } from "./roads";
import type { LoadedRoad, Road, Scores } from "./types";

export const DATA_BASE = "/data/us";

/**
 * The road squares (cells/) are too big for the site's own static files, so
 * they're served from GitHub Pages (11.31). Set NEXT_PUBLIC_CELLS_BASE to
 * "/data/us" to read local files while developing.
 */
export const CELLS_BASE = process.env.NEXT_PUBLIC_CELLS_BASE || "https://ethanmanco.github.io/sunday-line-data";

export interface DataIndex {
  version: number;
  generated: string;
  scoring_version: string | null;
  license: string;
  units: "imperial";
  regions: string[];
  bbox: [number, number, number, number];
  roads: number;
  cells: Record<string, number>;
  blocks: string[];
  /** Constants for scoring part of a road (11.26). */
  stretch?: import("./stretch").StretchModel;
}

/** The lower 48 (used before the data says otherwise). */
export const US_BBOX: [number, number, number, number] = [-125, 24.5, -66.9, 49.5];

/**
 * View width in degrees at which each level kicks in. Whole squares wait until
 * the view is this close (it was 4.5): every road is drawn before that (plan
 * 86), and a phone's view 4.5 wide needs up to 48 squares.
 */
export const CELLS_BELOW = 3;
export const BLOCKS_BELOW = 16;

/** `light`: only the short fields. `whole`: a light road with its whole line (a map square's), so it can open right away. */
export type RoadOnMap = LoadedRoad & {
  cell?: string; light?: boolean; whole?: boolean;
  /** A driver's road someone added (plan 134): the spot it comes from, and who added it. */
  added?: { spot: string; owner: string; by: { username: string; display_name: string } | null; about: string | null };
};

const json = <T,>(url: string) =>
  fetch(url, { cache: "no-cache" }).then((r) => {
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json() as Promise<T>;
  });

export const decode = (roads: Road[]): RoadOnMap[] => roads.map((r) => ({ ...r, coords: decodePolyline(r.line) }));

// ---- Road checks (11.38): what members flagged and the site admin accepted ----

export type CheckKind = "gravel" | "private" | "closed" | "rough" | "paved";
export const CHECK_REASON: Record<CheckKind, string> = {
  gravel: "gravel or dirt (members flagged it, checked)",
  private: "private or no entry (members flagged it, checked)",
  closed: "closed or doesn't go through (members flagged it, checked)",
  rough: "poor pavement (members flagged it, checked)",
  paved: "paved (members checked it)",
};

export type RoadChecks = Map<string, CheckKind[]>;

/**
 * Accepted road checks, loaded once per visit (empty if accounts are off). The
 * map doesn't wait for them: it draws the roads and applies them when they
 * come (useRoadData). Everything else waits up to 5 seconds. A failed load is
 * tried again half a minute later.
 */
export const roadChecks = askLater<RoadChecks>(async () => {
  const out: RoadChecks = new Map();
  const sb = getSupabase();
  if (!sb) return out;
  const { data, error } = await sb.from("road_checks").select("road_id, kind").eq("status", "accepted");
  if (error) throw error;
  for (const r of (data as { road_id: string; kind: CheckKind }[] | null) ?? []) {
    out.set(r.road_id, [...(out.get(r.road_id) ?? []), r.kind]);
  }
  return out;
}, new Map(), 5000, 30000);

/** Pavement a person's accepted check sets (plan 14.3): paved and fine, or rough. */
export const CHECK_PAVEMENT = { paved: 70, rough: 15 } as const;

type Weights = Record<string, number | string | number[]>;

/** Scores with a new Pavement, Overall moved by Pavement's weight. */
export function withPavement(s: Scores, pavement: number, ow: Weights): Scores {
  const w = (k: string) => (typeof ow[k] === "number" ? (ow[k] as number) : 0);
  const total = Object.keys(ow).reduce((t, k) => t + w(k), 0);
  const wp = w("pavement");
  if (!wp || total <= wp) return s;
  const at = unmeasuredAt(ow);
  const leftOut = s.pavement_known === 0 && (at === null || s.overall <= at); // Overall doesn't hold any pavement
  const counted = s.pavement_known === 0 ? (at ?? 0) : s.pavement;
  const without = leftOut ? s.overall : (s.overall * total - wp * counted) / (total - wp);
  const overall = Math.round(Math.min(100, Math.max(0, (without * (total - wp) + wp * pavement) / total)));
  return { ...s, pavement, pavement_known: 1, overall };
}

/**
 * A road with its accepted checks applied: gravel moves to Gravel; private,
 * closed, or rough leave Driver's roads; paved brings a road whose surface
 * needed a check onto Driver's roads (11.78), unless another check says otherwise.
 * With the scoring weights (index.json), paved sets an unmeasured road's
 * Pavement to 70 and rough sets it to 15, and Overall follows (plan 14.3).
 * Applying the same checks twice changes nothing more.
 */
export function withChecks<T extends Road>(r: T, kinds: CheckKind[] | undefined, ow?: Weights | null): T {
  if (!kinds?.length) return r;
  let scores = r.scores;
  let pavement = r.pavement;
  if (ow && kinds.includes("rough")) {
    scores = withPavement(scores, CHECK_PAVEMENT.rough, ow);
    pavement = pavement && { ...pavement, why: "rough, checked by people" };
  } else if (ow && kinds.includes("paved") && scores.pavement_known === 0) {
    scores = withPavement(scores, CHECK_PAVEMENT.paved, ow);
    pavement = pavement && { ...pavement, why: "paved, checked by people" };
  }
  const against = kinds.filter((k) => k !== "paved");
  if (!against.length) {
    if (r.category !== "unsure") return { ...r, scores, pavement };
    return { ...r, scores, pavement, category: "drivers", excluded: r.excluded.filter((e) => !e.includes("needs a check")) };
  }
  // The build applies accepted checks too (plan 14.3), so a reason may already be there.
  const excluded = [...r.excluded, ...against.map((k) => CHECK_REASON[k]).filter((e) => !r.excluded.includes(e))];
  const blocked = against.includes("private") || against.includes("closed");
  const category = blocked ? "other" : against.includes("gravel") ? "gravel" : r.category === "drivers" ? "other" : r.category;
  return { ...r, scores, pavement, category, excluded };
}

let indexP: Promise<DataIndex> | null = null;
export function loadIndex(): Promise<DataIndex> {
  indexP ??= json<DataIndex>(`${DATA_BASE}/index.json`).catch((e) => {
    indexP = null;
    throw e;
  });
  return indexP;
}

const cache = new Map<string, Promise<RoadOnMap[]>>();
/** A file's roads as published, without members' checks. */
function load(path: string): Promise<RoadOnMap[]> {
  let p = cache.get(path);
  if (!p) {
    p = json<{ roads: Road[] }>(`${path.startsWith("cells/") ? CELLS_BASE : DATA_BASE}/${path}`).then((d) => decode(d.roads)).catch((e) => {
      cache.delete(path);
      throw e;
    });
  }
  // Most recently used last.
  cache.delete(path);
  cache.set(path, p);
  return p;
}

// For the map, which applies members' checks itself (useRoadData).
export const loadTop = () => load("top.json");
/** Gravel and Bounties have their own lists for the zoomed-out map: top.json holds only driver's roads. */
export type OwnTop = "gravel" | "bounties";
export const loadOwnTop = (view: OwnTop) => load(`top-${view}.json`);
export const loadBlock = (key: string) => load(`blocks/${key}.json`);

/** Full squares kept: just enough that one after another in the same area loads once. */
const SPARE_CELLS = 8;

function dropSpareCells() {
  const spare = [...cache.keys()].filter((path) => path.startsWith("cells/"));
  for (const path of spare.slice(0, Math.max(0, spare.length - SPARE_CELLS))) cache.delete(path);
}

/** A square's full roads as published, without members' checks (the map puts those on itself). */
export function loadFullCell(key: string): Promise<RoadOnMap[]> {
  const p = load(`cells/${key}.json`);
  dropSpareCells();
  return p;
}

/** The part of a square with the roads left out of the usual lists. */
export const otherKey = (key: string) => `${key}-other`;

/**
 * A square for the map to hold (plan 67): `key`, or otherKey(key). Its encoded
 * lines aren't kept once decoded. A square that doesn't load is tried as the full
 * one, which a road kept offline has on the device.
 */
export function loadMapCell(key: string): Promise<RoadOnMap[]> {
  const path = `map/${key}.json`;
  let p = cache.get(path);
  if (!p) {
    p = json<{ roads: Road[] }>(`${CELLS_BASE}/${path}`)
      .then((d) => d.roads.map((r): RoadOnMap => ({ ...r, line: "", coords: decodePolyline(r.line), cell: key.replace("-other", ""), light: true, whole: true })))
      .catch((e) => {
        if (key.endsWith("-other")) throw e;
        return loadFullCell(key);
      })
      .catch((e) => {
        cache.delete(path);
        throw e;
      });
    cache.set(path, p);
  }
  return p;
}

/** The map is gone (a page without one), and its squares with it. */
export function releaseMapCells() {
  for (const path of [...cache.keys()]) if (path.startsWith("map/")) cache.delete(path);
}

async function checkedRoads(square: Promise<RoadOnMap[]>): Promise<RoadOnMap[]> {
  const [roads, checks, index] = await Promise.all([square, roadChecks.get(), loadIndex().catch(() => null)]);
  return checks.size ? roads.map((r) => withChecks(r, checks.get(r.id), index?.stretch?.overall)) : roads;
}

/** A square's full roads with members' checks applied, for anything but the map. Only the last few stay in memory. */
export const loadCell = (key: string) => checkedRoads(loadFullCell(key));

/** The map's small square with members' checks applied (plan 69): every road in the usual lists, light. */
export const loadLightCell = (key: string) => checkedRoads(loadMapCell(key));

/** The small squares read for something other than the map, newest last, and how many stay for the next time. */
const borrowed: string[] = [];
const SPARE_SMALL = 4;

/**
 * Every road in a square, light, for finding one without the full square
 * (plan 123): a third of the download, and far less to unpack.
 */
export async function lightRoads(key: string): Promise<RoadOnMap[]> {
  const parts = [key, otherKey(key)];
  for (const k of parts) {
    const i = borrowed.indexOf(k);
    // One the map already has isn't ours to let go of.
    if (i < 0 && cache.has(`map/${k}.json`)) continue;
    if (i >= 0) borrowed.splice(i, 1);
    borrowed.push(k);
  }
  for (const k of borrowed.splice(0, Math.max(0, borrowed.length - SPARE_SMALL * 2))) forgetCell(k);
  return (await Promise.all(parts.map(loadLightCell))).flat();
}

/** A square's usual roads for looking through once (plan 121): let go of right after, unless the map has it. */
export async function passingRoads(key: string): Promise<RoadOnMap[]> {
  const held = cache.has(`map/${key}.json`);
  try {
    return await loadLightCell(key);
  } finally {
    if (!held) forgetCell(key);
  }
}

/** Let go of a square the map no longer needs (11.82): a later visit downloads it again. */
export function forgetCell(key: string) {
  cache.delete(`map/${key}.json`);
}

/** Squares held at most (11.82), so a long look around doesn't fill a phone's memory. */
const MAX_CELLS = 64;

/**
 * Loaded squares, trimmed to MAX_CELLS: the ones the view wants stay, and so
 * does the open road's; the rest go, farthest from the view first.
 */
export function trimCells(m: Record<string, RoadOnMap[]>, want: string[], away: (k: string) => number, openId: string | null): Record<string, RoadOnMap[]> {
  const keys = Object.keys(m);
  if (keys.length <= MAX_CELLS) return m;
  const keep = new Set(want);
  if (openId) for (const k of keys) if (m[k].some((r) => r.id === openId)) keep.add(k);
  const drop = keys.filter((k) => !keep.has(k)).sort((a, b) => away(b) - away(a)).slice(0, keys.length - MAX_CELLS);
  if (!drop.length) return m;
  const out = { ...m };
  for (const k of drop) {
    delete out[k];
    forgetCell(k);
  }
  return out;
}

export function cellKey(lat: number, lon: number): string {
  return `${Math.floor(lat)}_${Math.floor(lon)}`;
}

export function roadCell(r: Road): string {
  const [w, s, e, n] = r.bbox;
  return cellKey((s + n) / 2, (w + e) / 2);
}

/** Keys of the squares (size 1 or 5 degrees) that touch a view. */
export function keysIn(b: Bounds, size: 1 | 5): string[] {
  const out: string[] = [];
  const lat0 = Math.floor(b[1] / size) * size;
  const lon0 = Math.floor(b[0] / size) * size;
  for (let lat = lat0; lat <= b[3]; lat += size) {
    for (let lon = lon0; lon <= b[2]; lon += size) out.push(`${lat}_${lon}`);
  }
  return out;
}

/** Which level of detail a view needs. */
export function levelFor(b: Bounds): "cells" | "blocks" | "top" {
  const width = b[2] - b[0];
  if (width <= CELLS_BELOW) return "cells";
  if (width <= BLOCKS_BELOW) return "blocks";
  return "top";
}

let roadCellsP: Promise<Record<string, string>> | null = null;
/** Roads by id, found through road-cells.json (which square each road is in). Missing ids are left out. */
export async function roadsById(ids: string[]): Promise<Record<string, RoadOnMap>> {
  if (!ids.length) return {};
  roadCellsP ??= json<Record<string, string>>(`${DATA_BASE}/road-cells.json`).catch((e) => {
    roadCellsP = null;
    throw e;
  });
  const cells = await roadCellsP.catch(() => ({} as Record<string, string>));
  // Old IDs a rebuild changed (11.81) are looked up as the road they became.
  let now: Record<string, string> = {};
  if (ids.some((id) => !cells[id])) {
    movedP ??= json<Record<string, string>>(`${DATA_BASE}/moved.json`).catch(() => ({}));
    now = await movedP;
  }
  const asked = new Map<string, string[]>();
  for (const id of ids) {
    const real = cells[id] ? id : now[id];
    if (real && cells[real]) asked.set(real, [...(asked.get(real) ?? []), id]);
  }
  const found: Record<string, RoadOnMap> = {};
  for (const key of new Set([...asked.keys()].map((id) => cells[id]))) {
    for (const r of await loadCell(key).catch(() => [] as RoadOnMap[])) for (const id of asked.get(r.id) ?? []) found[id] = r;
  }
  return found;
}
let movedP: Promise<Record<string, string>> | null = null;

/** Road names by ID from the site (11.82): a few bytes, where roadsById loads whole squares. */
export async function roadNames(ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const res = await fetch(`/api/road-names?ids=${ids.slice(0, 60).sort().join(",")}`).catch(() => null);
  return res?.ok ? ((await res.json()) as Record<string, string>) : {};
}
