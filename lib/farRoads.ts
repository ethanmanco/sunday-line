/**
 * Every road on the zoomed-out map (plan 86).
 *
 * Whole squares load only when zoomed in. Further out the map had the top two
 * roads per square, then the top eight, so the rest popped in together. These
 * vector tiles (pipeline/far.py) hold all of them: MapLibre loads and prepares
 * them off the main thread, and React never sees them. The roads with details
 * are drawn on top, in the same colors, as they arrive.
 */
import type { FilterSpecification, Map as MLMap, MapGeoJSONFeature, VectorTileSource } from "maplibre-gl";
import { CELLS_BASE } from "./roadData";
import type { View } from "./roads";

export const FAR = "sl-far";
/** The tiles' scheme: they're gzipped files, unpacked here because GitHub Pages can't say so. */
const SCHEME = "slfar";

/** From this zoom the tiles know which road is which. Further out a piece is
 * thousands of lines with nothing to open, and asking which one is under the
 * mouse took longer than drawing them all (plan 89). */
const IDS_FROM = 6;
export const farPickable = (zoom: number) => zoom >= IDS_FROM;

/** What the zoomed-out roads show: a view's set, and at least this many miles. Null hides them. */
export interface FarRoads {
  set: "drivers" | "scenic" | "gravel" | "bounties";
  minMiles: number;
}

/** The set behind a view. "All" shows the driver's roads, as its colors do. */
export function farSet(view: View): FarRoads["set"] {
  return view === "all" ? "drivers" : view;
}

const tiles = (set: FarRoads["set"]) => [`${SCHEME}://${set}/{z}/{x}/{y}`];

/** Unpacked if it's gzipped, as it is if a server already did. */
export async function unpack(data: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(data);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return data;
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

/** The pieces that didn't come, until they do or are all asked for again (plan 182). */
const farOut = new Set<string>();
const farWatchers = new Set<(out: boolean) => void>();
const tellFar = () => farWatchers.forEach((tell) => tell(farOut.size > 0));
function markFar(url: string, bad: boolean) {
  if (bad) farOut.add(url);
  else farOut.delete(url);
  tellFar();
}
/** Hears whether some of the zoomed-out map's roads are missing. */
export function watchFar(tell: (out: boolean) => void): () => void {
  farWatchers.add(tell);
  tell(farOut.size > 0);
  return () => {
    farWatchers.delete(tell);
  };
}

export function addFarProtocol(ml: Pick<typeof import("maplibre-gl"), "addProtocol">) {
  ml.addProtocol(SCHEME, async (req, abort) => {
    const res = await fetch(`${CELLS_BASE}/far/${req.url.slice(SCHEME.length + 3)}.pbf`, { signal: abort.signal }).catch((e) => {
      // The map moved on and let go of it: nothing's wrong.
      if (!abort.signal.aborted) markFar(req.url, true);
      throw e;
    });
    markFar(req.url, !res.ok && res.status !== 404);
    // No roads there, so no file.
    if (res.status === 404) return { data: new ArrayBuffer(0) };
    if (!res.ok) throw new Error(`${req.url}: ${res.status}`);
    return { data: await unpack(await res.arrayBuffer()) };
  });
}

export const farSource = () => ({ type: "vector" as const, tiles: tiles("drivers"), minzoom: 0, maxzoom: IDS_FROM, bounds: [-180, 17, -65, 72] as [number, number, number, number] });

/** What's on the map now, so an unchanged view loads nothing again. */
const on = new WeakMap<MLMap, string>();

export function showFar(map: MLMap, far: FarRoads | null) {
  if (!map.getLayer(FAR)) return;
  if (far) {
    if ((on.get(map) ?? "drivers") !== far.set) {
      // After the next frame, not now (plan 96): a filter or color change waiting for
      // that frame pauses the source, and MapLibre drops new tiles asked for while it's
      // paused. Gravel also changes the sort, so it kept showing the driver's roads.
      map.once("render", () => {
        if (on.get(map) !== far.set) return;
        (map.getSource(FAR) as VectorTileSource | undefined)?.setTiles(tiles(far.set));
        retryFar(map);
      });
      map.triggerRepaint();
    }
    on.set(map, far.set);
    // The farthest tiles have no lengths: with a shortest length picked, only the nearer ones can show.
    const filter = far.minMiles > 0 ? [">=", ["coalesce", ["get", "len"], 0], far.minMiles * 10] as unknown as FilterSpecification : null;
    map.setFilter(FAR, filter);
  }
  map.setLayoutProperty(FAR, "visibility", far ? "visible" : "none");
}

/**
 * Asks again for the pieces that didn't come (plan 182), by name: MapLibre 6.22
 * leaves a failed tile waiting forever when the whole source loads again.
 */
export function retryFar(map: MLMap) {
  if (!farOut.size || !map.getSource(FAR)) return;
  const pieces = [...farOut].map((url) => {
    const [z, x, y] = url.split("/").slice(-3).map(Number);
    return { z, x, y };
  });
  farOut.clear();
  tellFar();
  map.refreshTiles(FAR, pieces);
}

/** A tile road's ID and its square. Null in the farthest tiles, which are only lines. */
export function farRoad(f: MapGeoJSONFeature): { id: string; cell: string } | null {
  if (typeof f.id !== "number") return null;
  const sq = f.properties.sq as number;
  return { id: f.id.toString(16).padStart(12, "0"), cell: `${Math.floor(sq / 360)}_${(sq % 360) - 180}` };
}
