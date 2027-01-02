import { readFile } from "node:fs/promises";
import path from "node:path";
import { SITE_URL } from "./config";
import { memoryCache } from "./memoryCache";
import { CELLS_BASE, type DataIndex } from "./roadData";
import { applyFilters, DEFAULT_FILTERS } from "./roads";
import type { CitiesFile } from "./cityPages";
import { listedRoads, roadMore, type RoadMore } from "./roadPage";
import type { StatesFile } from "./statePages";
import type { Road } from "./types";

// Small files are read from disk (bundled with the server code). The road
// squares are many and large, so they're fetched from where the app loads
// them (GitHub Pages, 11.31) instead of being bundled into every server function.
//
// turbopackIgnore: the build can't tell which files are read here, so it put the
// whole folder into every function. next.config.ts (outputFileTracingIncludes)
// lists the files each page reads on request: a new one must be added there.
const DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "public", "data", "us");
const read = async <T,>(rel: string): Promise<T> => JSON.parse(await readFile(path.join(DIR, rel), "utf8")) as T;

/**
 * Read and parsed once, then kept in this server's memory: the files change only
 * with a deploy, and the biggest takes about 70 ms to parse. A failure isn't kept.
 */
export function once<T>(load: () => Promise<T>): () => Promise<T> {
  let kept: Promise<T> | null = null;
  return () => (kept ??= load().catch((e) => {
    kept = null;
    throw e;
  }));
}

export const loadIndex = once(() => read<DataIndex>("index.json"));

/** Each state's top driver's roads, for the state pages (lib/statePages.ts). */
export const loadStates = once(() => read<StatesFile>("states.json"));

/** The best driver's roads near each city, for the city pages (lib/cityPages.ts). */
export const loadCities = once(() => read<CitiesFile>("cities.json"));

/** The roads the sitemap has and road pages link to (lib/roadPage.ts). */
export const loadListed = once(async () =>
  listedRoads(...(await Promise.all([read<{ roads: Road[] }>("top.json"), loadStates(), loadCities()]))));

/** The links at the bottom of a road's page. Null if their files can't be read: the page works without them. */
export async function moreNear(r: Road): Promise<RoadMore | null> {
  try {
    return roadMore(r, await loadListed(), await loadStates(), await loadCities());
  } catch {
    return null;
  }
}

export interface HomeSeed { index: DataIndex; top: Road[] }

/**
 * The data index and the first roads on the home list, put in the page itself
 * so phones show the list before any download (11.67). Null where the files
 * aren't bundled (next.config.ts); those pages load them as before.
 */
export const homeSeed = (): Promise<HomeSeed | null> => loadSeed().catch(() => null);
const loadSeed = once(async (): Promise<HomeSeed> => {
  const [index, top] = await Promise.all([loadIndex(), read<{ roads: Road[] }>("top.json")]);
  return { index, top: applyFilters(top.roads, DEFAULT_FILTERS, [-98.5, 39.8], null).slice(0, 24) };
});
const loadRoadCells = once(() => read<Record<string, string>>("road-cells.json"));

// Never saved in Vercel's Runtime Cache (12.8): a square is a few hundred KB,
// and every 8 KB saved is one write. The last few squares stay in this server's
// memory, and the CDN keeps the finished page (next.config.ts).
const cells = memoryCache(async (key): Promise<{ roads: Road[] }> => {
  // Tagged with this deploy, so a new deploy (new road data) never gets a cached old square.
  const v = process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev";
  const res = await fetch(`${CELLS_BASE.startsWith("/") ? SITE_URL + CELLS_BASE : CELLS_BASE}/cells/${key}.json?v=${encodeURIComponent(v)}`,
    { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`cell ${key}: ${res.status}`);
  return res.json() as Promise<{ roads: Road[] }>;
}, 8, 3600_000);

/** Every road in one-degree squares, for a picture's background (plan 163). One that can't be loaded is left out. */
export async function roadsInSquares(keys: string[]): Promise<Road[]> {
  return (await Promise.all(keys.map((k) => cells.get(k).then((c) => c.roads, () => [])))).flat();
}

const loadMoved = once(() => read<Record<string, string>>("moved.json"));

/**
 * The road an old road ID became, when a rebuild changed it (11.81; written by
 * pipeline/tiles.py). Null if it isn't a moved road.
 */
export async function movedRoad(id: string): Promise<string | null> {
  if (!/^[a-f0-9]{12}$/.test(id)) return null;
  return (await loadMoved().catch(() => ({} as Record<string, string>)))[id] ?? null;
}

/**
 * A road by ID, from its square's file, or null if there's no such road.
 * Throws if the square can't be loaded: the CDN would keep a "not found", but
 * it doesn't keep an error.
 */
export async function findRoad(id: string): Promise<Road | null> {
  if (!/^[a-f0-9]{12}$/.test(id)) return null;
  const key = (await loadRoadCells())[id];
  if (!key || !/^-?\d+_-?\d+$/.test(key)) return null;
  return (await cells.get(key)).roads.find((r) => r.id === id) ?? null;
}

const nameFiles = memoryCache((two) => read<Record<string, string>>(`road-names/${two}.json`), 64, 3600_000);

/** A road's name by ID, from the small names files in this site (12.8). */
export async function roadName(id: string): Promise<string | null> {
  if (!/^[a-f0-9]{12}$/.test(id)) return null;
  return (await nameFiles.get(id.slice(0, 2)).catch(() => ({} as Record<string, string>)))[id] ?? null;
}
