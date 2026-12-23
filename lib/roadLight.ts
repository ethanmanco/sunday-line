/**
 * How road spots, day routes and the picked road stand out on the map: rings of
 * color around them, and once when one is opened, a soft sheen that runs along
 * it, which also shows which way a day route is driven. (Plan 99 lit roads from
 * underneath instead; plan 103 took that back out.)
 */
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, LayerSpecification, Map as MLMap } from "maplibre-gl";
import { cumulative, pointAt } from "./spots";

type LL = [number, number];
type Paint = Record<string, unknown>;

const byZoom = (z: number[], v: number[]) => ["interpolate", ["linear"], ["zoom"], ...z.flatMap((x, i) => [x, v[i]])] as unknown as ExpressionSpecification;
const Z = [6, 10, 15];
const round = { "line-cap": "round", "line-join": "round" } as const;

const LIGHT_MAP_EDGE = "#1d232b";

/**
 * Spots (11.48, 11.52): whose a spot is shows as color. A road spot is wrapped in
 * one ring per owner color (yours innermost), drawn as wider lines under it so
 * loops and ends close cleanly. The center is the road's score color when it's
 * rated; unrated ones are hollow (dark center).
 */
export function spotRoadLayers(score: ExpressionSpecification): LayerSpecification[] {
  const none = ["==", ["get", "id"], ""] as FilterSpecification;
  const color = ["case", ["has", "score"], score, "#14181f"] as unknown as ExpressionSpecification;
  const width = (a: number, b: number) => ["interpolate", ["linear"], ["zoom"], 8, a, 14, b] as unknown as ExpressionSpecification;
  const line = (id: string, paint: Paint, filter: FilterSpecification, layout = {}) =>
    ({ id, type: "line", source: "public-spots", layout: { ...round, ...layout }, paint, filter }) as LayerSpecification;
  return [
    line("ps-band", {
      "line-color": ["get", "color"],
      // Center width plus a ring of 1.5px (zoomed out) to 2.5px (zoomed in) per side, per color.
      "line-width": ["interpolate", ["linear"], ["zoom"],
        8, ["+", 2, ["*", ["+", ["get", "r"], 1], 3]],
        14, ["+", 4, ["*", ["+", ["get", "r"], 1], 5]]],
    // Outer rings first, so each inner ring sits on top of the one around it.
    }, ["has", "band"], { "line-sort-key": ["-", 0, ["get", "r"]] }),
    line("ps-line", { "line-color": color, "line-width": width(2, 4) }, ["all", ["==", ["geometry-type"], "LineString"], ["!", ["has", "band"]]] as unknown as FilterSpecification),
    line("ps-focus-line", { "line-color": "#ffffff", "line-width": width(9, 17) }, none),
    line("ps-focus-line-top", { "line-color": color, "line-width": width(3, 6) }, none),
  ];
}

/** The picked spot's outline: white disappears on light maps, like the open road's (lib/mapThemes.ts). */
export function paintSpotEdge(map: MLMap, light: boolean) {
  if (map.getLayer("ps-focus-line")) map.setPaintProperty("ps-focus-line", "line-color", light ? LIGHT_MAP_EDGE : "#ffffff");
}

// ---- The sheen that runs along a road ----

const RUN = "road-light";
/** The sheen's length and speed, in screen pixels, and how long one road may take. */
const TRAIL_PX = 150;
const PX_PER_MS = 0.75;
const MIN_MS = 500;
const MAX_MS = 1500;

/**
 * Only on the road itself, and soft all around. The blur and the coarser line also
 * hide where it folds over itself in tight curves.
 */
export function addRunLight(map: MLMap, before?: string) {
  map.addSource(RUN, { type: "geojson", lineMetrics: true, tolerance: 1.5, data: { type: "FeatureCollection", features: [] } });
  const sheen = ["interpolate", ["linear"], ["line-progress"], 0, "rgba(255, 255, 255, 0)", 0.6, "rgba(255, 255, 255, 0.45)", 1, "rgba(255, 255, 255, 0)"] as unknown as ExpressionSpecification;
  map.addLayer({ id: "run-sheen", type: "line", source: RUN, layout: round, paint: { "line-gradient": sheen, "line-width": byZoom(Z, [2.5, 5, 8.5]), "line-blur": byZoom(Z, [1.5, 3, 4]) } }, before);
}

/** The stretch of a line between two distances along it. */
export function stretch(coords: LL[], cum: number[], a: number, b: number): LL[] {
  const out: LL[] = [pointAt(coords, cum, a)];
  for (let i = 0; i < coords.length; i++) if (cum[i] > a && cum[i] < b) out.push(coords[i]);
  out.push(pointAt(coords, cum, b));
  return out;
}

/** Runs one sheen along each line in turn, once. Returns a way to stop it. */
export function runLight(map: MLMap, lines: LL[][]): () => void {
  const src = () => map.getSource(RUN) as GeoJSONSource | undefined;
  const clear = () => src()?.setData({ type: "FeatureCollection", features: [] });
  const roads = lines.filter((l) => l.length > 1).map((coords) => ({ coords, cum: cumulative(coords) }));
  if (!roads.length || !src() || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  let frame = 0;
  let i = 0;
  let began = 0;
  let ms = 0;
  let trail = 0;
  const step = (now: number) => {
    const { coords, cum } = roads[i];
    const total = cum[cum.length - 1];
    if (!began) {
      began = now;
      const mPerPx = (40_075_017 * Math.cos((coords[0][1] * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
      ms = Math.min(MAX_MS, Math.max(MIN_MS, total / mPerPx / PX_PER_MS));
      trail = Math.min(total * 0.6, TRAIL_PX * mPerPx);
    }
    // It runs off the end, so its trail follows it out instead of stopping short.
    const t = (now - began) / ms;
    const head = (total + trail) * (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
    if (t < 1) {
      const a = Math.max(0, head - trail), b = Math.min(total, head);
      if (b > a) src()?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: stretch(coords, cum, a, b) } });
    } else {
      began = 0;
      if (++i >= roads.length) return clear();
    }
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => {
    cancelAnimationFrame(frame);
    clear();
  };
}
