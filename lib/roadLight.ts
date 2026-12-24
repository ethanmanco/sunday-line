/**
 * How road spots, day routes and the picked road stand out on the map: rings of
 * color around them, and once when one is opened, a soft sheen that runs along
 * it, which also shows which way a day route is driven. (Plan 99 lit roads from
 * underneath instead; plan 103 took that back out.)
 */
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, LayerSpecification, Map as MLMap } from "maplibre-gl";
import { themedScoreRamp, type MapTheme } from "./mapThemes";
import { markPaint, ownerColor } from "./spotMark";
import { cumulative, pointAt } from "./spots";

type LL = [number, number];
type Paint = Record<string, unknown>;

const byZoom = (z: number[], v: number[]) => ["interpolate", ["linear"], ["zoom"], ...z.flatMap((x, i) => [x, v[i]])] as unknown as ExpressionSpecification;
const Z = [6, 10, 15];
const round = { "line-cap": "round", "line-join": "round" } as const;

const LIGHT_MAP_EDGE = "#1d232b";

/**
 * Saved roads (11.48, 116, 117). Yours and your groups' are one solid line in the
 * owner's color, so they stand apart from the scored roads; several owners take
 * turns along it in equal stretches (each color is drawn over the one before it
 * with shorter dashes). Everything else, a public road or a route's, keeps its
 * score color with a thin plain edge; unrated ones are hollow (dark center), or
 * `unrated` where no scores are shown. The open one shows its score color.
 */
const OWN: [string, string, number[] | null][] = [
  ["ps-own", "1/", null], ["ps-own-2", "2/2", [5, 5]], ["ps-own-3", "2/3", [10, 5]], ["ps-own-4", "3/3", [5, 10]],
];
const HOLLOW = "#14181f";
const CASING_DARK = "#11151b";
const centerColor = (score: ExpressionSpecification, unrated: string | ExpressionSpecification, light = false) =>
  ["case", ["has", "score"], score, ["has", "own"], ownerColor(light), unrated] as unknown as ExpressionSpecification;
export const SPOT_LINE_LAYERS = ["ps-line", "ps-gap", "ps-band", ...OWN.map(([id]) => id)];

export function spotRoadLayers(score: ExpressionSpecification, source = "public-spots", unrated: string | ExpressionSpecification = HOLLOW): LayerSpecification[] {
  const none = ["==", ["get", "id"], ""] as FilterSpecification;
  const color = centerColor(score, unrated);
  const z = [7, 11, 15];
  const isLine = ["==", ["geometry-type"], "LineString"], own = ["has", "own"], band = ["has", "band"];
  const all = (...f: unknown[]) => ["all", ...f] as unknown as FilterSpecification;
  const line = (id: string, paint: Paint, filter: FilterSpecification, layout = {}) =>
    ({ id, type: "line", source, layout: { ...round, ...layout }, paint, filter }) as LayerSpecification;
  const ownOr = (a: number, b: number) => ["case", own, a, b];
  return [
    line("ps-band", { "line-color": ownerColor(false), "line-width": byZoom(z, [4.5, 9, 15]) }, all(band, ["!", own])),
    line("ps-gap", {
      "line-color": CASING_DARK,
      "line-width": ["interpolate", ["linear"], ["zoom"], z[0], ownOr(4.4, 3), z[1], ownOr(7.8, 6.2), z[2], ownOr(13, 10.5)],
    }, all(isLine, ["!", band])),
    line("ps-line", { "line-color": color, "line-width": byZoom(z, [1.8, 3.8, 7]) }, all(isLine, ["!", band], ["!", own])),
    ...OWN.map(([id, which, dash]) => line(id,
      { "line-color": ownerColor(false), "line-width": byZoom(z, [2.6, 5, 9]), ...(dash ? { "line-dasharray": dash } : {}) },
      all(own, band, ["==", ["slice", ["get", "band"], 0, which.length], which]),
      dash ? { "line-cap": "butt" } : {})),
    line("ps-focus-line", { "line-color": "#ffffff", "line-width": byZoom(z, [7, 12, 19]) }, none),
    line("ps-focus-line-top", { "line-color": color, "line-width": byZoom(z, [2.5, 5, 9]) }, none),
  ];
}

/** Spots for a light or dark map: white outlines disappear on light ones, like the open road's (lib/mapThemes.ts). */
export function paintSpots(map: MLMap, light: boolean, theme: MapTheme) {
  if (!map.getLayer("ps-point")) return;
  const edge = light ? LIGHT_MAP_EDGE : "#ffffff";
  map.setPaintProperty("ps-focus-line", "line-color", edge);
  map.setPaintProperty("ps-focus-point", "circle-color", edge);
  map.setPaintProperty("ps-gap", "line-color", light ? "#ffffff" : CASING_DARK);
  for (const id of ["ps-line", "ps-focus-line-top"]) {
    map.setPaintProperty(id, "line-color", centerColor(themedScoreRamp(theme), light ? "#ffffff" : HOLLOW, light));
  }
  for (const id of ["ps-band", ...OWN.map(([own]) => own)]) map.setPaintProperty(id, "line-color", ownerColor(light));
  const { image, text } = markPaint(light);
  map.setLayoutProperty("ps-point", "icon-image", image);
  for (const [k, v] of Object.entries(text)) map.setPaintProperty("ps-point", k as "text-color", v as string);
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
