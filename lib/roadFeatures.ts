// The roads on the map as MapLibre features, and what changed since the last
// time (plan 67). Handing MapLibre every road again copies them all to its
// worker, which froze a phone for up to a second each time a few more arrived.

import type { GeoJSONSourceDiff } from "maplibre-gl";
import type { LoadedRoad } from "./types";

type ScoreKey = "overall" | "scenic" | "twisty";

type Feature = GeoJSON.Feature<GeoJSON.LineString, { id: string; name: string; score: number }>;

const roadFeature = (r: LoadedRoad, key: ScoreKey): Feature => ({
  type: "Feature",
  properties: { id: r.id, name: r.name, score: r.scores[key] },
  geometry: { type: "LineString", coordinates: r.coords },
});

/** What's on the map now, by road ID. */
export type DrawnRoads = Map<string, Feature>;

/**
 * The roads to draw, and the change from what's drawn. `diff` is null when so
 * much changed that sending them all is less work (a new filter, the first roads).
 */
export function roadChanges(drawn: DrawnRoads, roads: LoadedRoad[], key: ScoreKey): { next: DrawnRoads; diff: GeoJSONSourceDiff | null } {
  const next: DrawnRoads = new Map();
  const add: Feature[] = [];
  for (const r of roads) {
    const had = drawn.get(r.id);
    const same = had && had.geometry.coordinates === r.coords && had.properties.score === r.scores[key] && had.properties.name === r.name;
    const f = same ? had : roadFeature(r, key);
    if (!same) add.push(f);
    next.set(r.id, f);
  }
  const remove = [...drawn.keys()].filter((id) => !next.has(id));
  return { next, diff: !drawn.size || add.length > next.size * 0.8 ? null : { add, remove } };
}
