// Keep a road or a spot for when there's no signal (11.83, plan 135). Saves, on this device only:
// the road's square (its full details), the street map, terrain and label
// tiles along it, and the app itself, into the cache the service worker
// (public/sw.js) answers from when the network doesn't.
//
// The list of kept roads lives in this browser's storage. Nothing about it is
// sent anywhere.

import { decodePolyline } from "./polyline";
import { CELLS_BASE, loadFullCell, roadCell, type RoadOnMap } from "./roadData";
import { streetsRequest } from "./mapStyle";
import type { RoadScore, Spot } from "./spots";

const CACHE = "sl-offline-v1";
const STATIC = "sl-static-v1";
const PAGES = "sl-pages-v1";
const DATA = "sl-data-v1";
const KEY = "sl-offline-roads";

export interface KeptRoad {
  id: string;
  name: string;
  near: string | null;
  state: string | null;
  cell: string;
  bytes: number;
  at: string;
  /** Everything saved for it, so removing it frees what no other kept road uses. */
  urls: string[];
  /** One someone added isn't in any square, so it's kept here itself, without its decoded line (plan 134). */
  road?: Omit<RoadOnMap, "coords">;
  /** The spot it was kept from (plan 135). `cell` is empty when that's all there is: a place, or a road that isn't scored. */
  spot?: Spot;
  score?: RoadScore | null;
  /** The road's own name, when `name` is what the spot calls it. */
  roadName?: string;
}

/** What to keep: a road, a spot, or a spot and the scored road it's on. */
export interface Keepable {
  road?: RoadOnMap | null;
  spot?: Spot | null;
  score?: RoadScore | null;
}

/** Your own spots and public ones. One you only see through a private group isn't yours to take along. */
export const canKeepSpot = (s: Spot, me: string | null | undefined) => s.public_status === "approved" || (!!me && s.owner_id === me);

/** The kept copy of this spot, or of the road it's on. */
export const keptSpot = (list: KeptRoad[], s: Pick<Spot, "id" | "road_id">) =>
  list.find((k) => k.id === s.id || k.spot?.id === s.id || k.road?.added?.spot === s.id || k.id === s.road_id) ?? null;

/** The spot itself, without which of your groups it's in. */
function bareSpot(s: Spot): Spot {
  const { id, owner_id, kind, name, description, category, lat, lng, road_id, road_region, start_frac, end_frac, line,
    show_on_profile, public_status, public_note, submitted_at, reviewed_at, created_at } = s;
  return { id, owner_id, kind, name, description, category, lat, lng, road_id, road_region, start_frac, end_frac, line,
    show_on_profile, public_status, public_note, submitted_at, reviewed_at, created_at };
}

/**
 * The kept list brought up to date (plan 135): your deleted spots go, edited ones
 * change, and so does anyone's that left the public map or that was someone
 * else's on this device. `me` is null once signed out, and undefined when it isn't
 * known: with no signal a sign-in can't be renewed, and that mustn't lose anything.
 * `mine` and `pub` are null when they haven't loaded.
 */
export function freshKept(list: KeptRoad[], me: string | null | undefined, mine: Spot[] | null, pub: Pick<Spot, "id">[] | null): KeptRoad[] {
  return list.flatMap((k) => {
    const of = k.spot ? { id: k.spot.id, owner: k.spot.owner_id, open: k.spot.public_status === "approved" }
      : k.road?.added ? { id: k.road.added.spot, owner: k.road.added.owner, open: true } : null;
    if (!of) return k;
    // A scored road stays kept; only the spot on it goes.
    const without = (): KeptRoad[] => (k.spot && (k.cell || k.road) ? [{ ...k, name: k.roadName ?? k.name, spot: undefined, score: undefined, roadName: undefined }] : []);
    if (me && of.owner === me) {
      if (!mine) return k;
      const now = mine.find((s) => s.id === of.id);
      if (!now) return without();
      if (!k.spot) return now.public_status === "approved" ? k : without();
      const next = bareSpot(now);
      return JSON.stringify(next) === JSON.stringify(k.spot) ? k : { ...k, spot: next, name: k.name === k.spot.name ? next.name : k.name };
    }
    if (!of.open) return me === undefined ? k : without();
    return pub && !pub.some((s) => s.id === of.id) ? without() : k;
  });
}

/** Do that, and free what's no longer kept. */
export async function refreshKept(me: string | null | undefined, mine: Spot[] | null, pub: Pick<Spot, "id">[] | null): Promise<void> {
  const list = keptRoads();
  const next = freshKept(list, me, mine, pub);
  if (next.length === list.length && next.every((k, i) => k === list[i])) return;
  saveList(next);
  const ids = new Set(next.map((k) => k.id));
  await freeFiles(list.filter((k) => !ids.has(k.id)), next);
}

/** A kept road with everything about it. Null for a spot that isn't on a scored road, or if its square doesn't have it. */
export async function openKept(k: KeptRoad): Promise<RoadOnMap | null> {
  if (k.road) return { ...k.road, coords: decodePolyline(k.road.line) };
  if (!k.cell) return null;
  // Without waiting for members' road checks, which can't come with no signal. The map adds them once they do.
  return (await loadFullCell(k.cell)).find((r) => r.id === k.id) ?? null;
}

export function offlineSupported(): boolean {
  return typeof window !== "undefined" && "caches" in window && "serviceWorker" in navigator;
}

export function keptRoads(): KeptRoad[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as KeptRoad[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveList(list: KeptRoad[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage full or blocked: the files are cached, the list just isn't kept.
  }
  window.dispatchEvent(new Event("sl-offline"));
}

export const isKept = (id: string) => keptRoads().some((k) => k.id === id);

// ---- Which tiles: the whole area zoomed out, a strip along the road zoomed in ----

const tileX = (lng: number, z: number) => Math.floor(((lng + 180) / 360) * 2 ** z);
const tileY = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

/**
 * Tiles z/x/y covering a road from minZ to maxZ: every tile it crosses, plus
 * one all around from `ringFrom` in. Zoomed-out tiles cover big areas and
 * weigh the most, so those are just the road's own.
 */
export function roadTiles(coords: [number, number][], minZ: number, maxZ: number, ringFrom = 9): string[] {
  const out = new Set<string>();
  for (let z = minZ; z <= maxZ; z++) {
    const pad = z >= ringFrom ? 1 : 0;
    // Points along the road, at least one per tile width, so no tile is skipped.
    for (let i = 0; i < coords.length; i++) {
      const [lng, lat] = coords[i];
      const [lng2, lat2] = coords[Math.min(i + 1, coords.length - 1)];
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(tileX(lng2, z) - tileX(lng, z)), Math.abs(tileY(lat2, z) - tileY(lat, z)))));
      for (let k = 0; k <= steps; k++) {
        const x = tileX(lng + ((lng2 - lng) * k) / steps, z);
        const y = tileY(lat + ((lat2 - lat) * k) / steps, z);
        for (let dx = -pad; dx <= pad; dx++) for (let dy = -pad; dy <= pad; dy++) out.add(`${z}/${x + dx}/${y + dy}`);
      }
    }
  }
  return [...out];
}

/** The street map's tile address now (it changes weekly), from what the map loaded, or OpenFreeMap's list. */
async function streetTemplate(): Promise<string | null> {
  const seen = performance.getEntriesByType("resource").map((e) => e.name)
    .find((u) => /\/(planet|streets)\/[^/]+\/\d+\/\d+\/\d+\.pbf$/.test(u));
  if (seen) return seen.replace(/\d+\/\d+\/\d+\.pbf$/, "{z}/{x}/{y}.pbf");
  try {
    const tj = (await (await fetch(streetsRequest("https://tiles.openfreemap.org/planet").url)).json()) as { tiles: string[] };
    return streetsRequest(tj.tiles[0]).url;
  } catch {
    return null;
  }
}

const DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

async function fetchAll(urls: string[], cacheName: string, onEach: (bytes: number) => void) {
  const cache = await caches.open(cacheName);
  let next = 0;
  const one = async () => {
    while (next < urls.length) {
      const url = urls[next++];
      try {
        const res = await fetch(url, { mode: "cors", credentials: "omit" });
        if (!res.ok) {
          onEach(0);
          continue;
        }
        const body = await res.blob();
        await cache.put(url, new Response(body, { headers: res.headers }));
        onEach(body.size);
      } catch {
        onEach(0);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, one));
}

/**
 * Save a road or a spot for offline use. Reports progress from 0 to 1; returns
 * what was kept. Fails only if the road's own square can't be saved.
 */
export async function keepOffline({ road, spot, score }: Keepable, progress: (done: number) => void): Promise<KeptRoad> {
  if (!road && !spot) throw new Error("Couldn't save it. Try again.");
  const cell = road && !road.added ? road.cell ?? roadCell(road) : null;
  const cellUrl = cell && `${CELLS_BASE.startsWith("/") ? location.origin + CELLS_BASE : CELLS_BASE}/cells/${cell}.json`;
  const line = !road && spot!.kind === "road" && spot!.line ? decodePolyline(spot!.line) as [number, number][] : [];
  const coords: [number, number][] = road ? road.coords : line.length ? line : [[spot!.lng, spot!.lat]];
  const street = await streetTemplate();
  const tiles = street ? roadTiles(coords, 5, 14).map((t) => street.replace("{z}/{x}/{y}", t)) : [];
  const terrain = roadTiles(coords, 7, 13).map((t) => DEM.replace("{z}/{x}/{y}", t));
  // Label fonts the map used (street names, town names).
  const fonts = [...new Set(performance.getEntriesByType("resource").map((e) => e.name).filter((u) => /\/fonts\/.+\.pbf$/.test(u)))];
  // The app's own files: those loaded so far, and every one the home page
  // (the app's offline start) names, so it opens with no signal.
  const home = await fetch("/", { cache: "no-store" }).then((r) => r.text()).catch(() => "");
  const named = [...home.matchAll(/["'(](\/_next\/static\/[^"'()\s\\]+)/g)].map((m) => location.origin + m[1]);
  // The map's helper file by name: on a first visit it loads before the service
  // worker is there to save it, and not every browser lists it.
  const helper = await import("maplibre-gl").then((ml) => [new URL(ml.getWorkerUrl(), location.origin).href]).catch(() => []);
  const app = [...new Set([...performance.getEntriesByType("resource").map((e) => e.name), ...named, ...helper]
    .filter((u) => u.startsWith(location.origin) && /\/(_next\/static|maplibre|icons)\//.test(u)))];

  // The street map's tile list, under both addresses the map may ask (11.80).
  const lists = [...new Set(["https://tiles.openfreemap.org/planet", streetsRequest("https://tiles.openfreemap.org/planet").url])];
  const road_urls = [...(cellUrl ? [cellUrl] : []), ...lists, ...tiles, ...terrain, ...fonts];
  const total = road_urls.length + app.length + 3;
  let done = 0;
  let bytes = 0;
  const tick = (b: number) => {
    bytes += b;
    progress(++done / total);
  };

  // The square first: without it the road can't open offline.
  if (cellUrl) {
    const cache = await caches.open(CACHE);
    const res = await fetch(cellUrl);
    if (!res.ok) throw new Error("Couldn't download this road. Check your connection.");
    const body = await res.blob();
    await cache.put(cellUrl, new Response(body, { headers: res.headers }));
    tick(body.size);
  }

  await fetchAll(road_urls.filter((u) => u !== cellUrl), CACHE, tick);
  await fetchAll(app, STATIC, () => tick(0));
  // The app shell and the map's index files.
  await fetchAll([`${location.origin}/`], PAGES, () => tick(0));
  await fetchAll([`${location.origin}/data/us/index.json`, `${location.origin}/data/us/top.json`], DATA, () => tick(0));

  // Ask the browser not to clear these when space is short (where it supports that).
  navigator.storage?.persist?.().catch(() => {});

  const kept: KeptRoad = {
    id: road?.id ?? spot!.id, name: spot?.name ?? road!.name, near: road ? road.near : score?.details?.near ?? null,
    state: road ? road.state : score?.details?.state ?? null, cell: cell ?? "", bytes, at: new Date().toISOString(), urls: road_urls,
  };
  if (road?.added) {
    const itself: Omit<RoadOnMap, "coords"> & { coords?: unknown } = { ...road };
    delete itself.coords;
    kept.road = itself;
  }
  // A road you added yourself is that road already.
  if (spot && road?.added?.spot !== spot.id) Object.assign(kept, { spot: bareSpot(spot), score: score ?? null, roadName: road?.name });
  saveList([...keptRoads().filter((k) => k.id !== kept.id), kept]);
  return kept;
}

/** Remove a kept road, and the files no other kept road needs. */
export async function forgetOffline(id: string): Promise<void> {
  const list = keptRoads();
  const gone = list.find((k) => k.id === id);
  const rest = list.filter((k) => k.id !== id);
  saveList(rest);
  if (gone) await freeFiles([gone], rest);
}

async function freeFiles(gone: KeptRoad[], rest: KeptRoad[]) {
  if (!gone.length || !("caches" in window)) return;
  const still = new Set(rest.flatMap((k) => k.urls));
  const cache = await caches.open(CACHE);
  await Promise.all(gone.flatMap((k) => k.urls).filter((u) => !still.has(u)).map((u) => cache.delete(u)));
}

/**
 * Whether the site can be reached right now. Phones often say they're online
 * with no data getting through, so this asks the site itself (never a saved copy).
 */
export async function reachable(): Promise<boolean> {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 5000);
    const res = await fetch("/api/road-names?ids=", { cache: "no-store", signal: ctl.signal });
    clearTimeout(t);
    return res.ok;
  } catch {
    return false;
  }
}

export function sizeText(bytes: number): string {
  return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}
