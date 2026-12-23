/**
 * How a road stands out on the map (plan 99). Not a white outline, which blurred
 * into the bright roads it was meant to lift: light spills out from under the
 * road, like underglow on a car, and the road keeps its own score color on top.
 * A picked road also has a pale line down its middle, like a lit tube, and one
 * light runs along it, which shows which way a day route is driven.
 * On light maps, where nothing can glow, the underglow is a highlighter's stripe.
 */
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, LayerSpecification, Map as MLMap } from "maplibre-gl";
import { cumulative, pointAt } from "./spots";

type LL = [number, number];
type Paint = Record<string, unknown>;

const byZoom = (z: number[], v: number[]) => ["interpolate", ["linear"], ["zoom"], ...z.flatMap((x, i) => [x, v[i]])] as unknown as ExpressionSpecification;
const Z = [6, 10, 15];
const round = { "line-cap": "round", "line-join": "round" } as const;

// ---- The light itself ----
// Drawn as a heatmap of points along the road. A wide blurred line folds over
// itself in tight curves and throws spikes; points only add up, so hairpins pool
// light the way a real one would. A heatmap has one color, so each color is a layer.

/** Meters between points, and the most points one road gets (longer ones are spaced out and weigh more). */
const STEP_M = 60;
const MOST_POINTS = 1500;

/** The points that light a line: every STEP_M, or further apart on a very long road, with the weight that makes up for it. */
export function lightPoints(line: LL[]): { points: LL[]; weight: number } {
  if (line.length < 2) return { points: [], weight: 1 };
  const cum = cumulative(line);
  const total = cum[cum.length - 1];
  const step = Math.max(STEP_M, total / MOST_POINTS);
  const points: LL[] = [];
  let i = 1;
  for (let d = 0; d <= total; d += step) {
    while (i < cum.length - 1 && cum[i] < d) i++;
    const t = (d - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
    points.push([line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]);
  }
  return { points, weight: step / STEP_M };
}

export interface Glow { color: string; points: LL[]; weight: number }
export const glowOf = (lines: LL[][], color: string): Glow[] => lines.map((l) => ({ color, ...lightPoints(l) }));

/** Turns each owner's color takes along a road whose spot has several. */
const TURNS = 5;
/** A road spot's light in its owners' colors, changing along the road, so each one shows wherever you look. */
export function spotGlow(line: LL[], colors: string[]): Glow[] {
  const { points, weight } = lightPoints(line);
  if (colors.length < 2) return [{ color: colors[0], points, weight }];
  const n = colors.length * TURNS;
  return colors.map((color, k) => ({ color, weight, points: points.filter((_, i) => Math.floor((i / points.length) * n) % colors.length === k) }));
}

/** How bright: a road under the mouse, the open one, or a spot, whose color says whose it is and so has to read at a glance. */
type Look = "soft" | "strong" | "owner";

function heat(color: string, light: boolean, look: Look): Paint {
  const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)).join(", ");
  const at = (a: number) => `rgba(${rgb}, ${a})`;
  return {
    "heatmap-weight": ["get", "w"],
    "heatmap-radius": byZoom(Z, light ? (look === "owner" ? [13, 20, 34] : [10, 15, 26]) : look === "strong" ? [16, 24, 40] : look === "owner" ? [13, 21, 37] : [13, 19, 32]),
    // Zooming in one step doubles the pixels between points, so each one counts double.
    "heatmap-intensity": ["interpolate", ["exponential", 2], ["zoom"], 7, 0.024, 17, 0.024 * 1024],
    "heatmap-opacity": look === "owner" ? (light ? 0.85 : 1) : light ? 0.6 : look === "strong" ? 0.8 : 0.7,
    // Light maps: an even stripe with soft edges, like a highlighter. Dark ones: brightest at the road.
    "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], ...(light
      ? [0, at(0), 0.1, at(0), 0.3, at(0.7), 1, at(0.75)]
      : look === "owner" ? [0, at(0), 0.12, at(0.15), 0.4, at(0.62), 1, at(1)]
      : [0, at(0), 0.2, at(0.16), 0.6, at(0.6), 1, at(0.9)])],
  };
}

/** What each light shows now, to repaint it when the map turns light or dark. */
const lit = new WeakMap<MLMap, Map<string, { colors: string[]; look: Look }>>();

/** Light a set of roads (`id`: "hover", "picked" or "spots"), below every road. Replaces what that light showed. */
export function setGlow(map: MLMap, id: string, glows: Glow[], light: boolean, look: Look, before: string) {
  const source = `glow-${id}`;
  const data: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: glows.filter((g) => g.points.length).map((g) => ({ type: "Feature", properties: { c: g.color, w: g.weight }, geometry: { type: "MultiPoint", coordinates: g.points } })),
  };
  const src = map.getSource(source) as GeoJSONSource | undefined;
  if (src) src.setData(data);
  else map.addSource(source, { type: "geojson", data });
  const all = lit.get(map) ?? new Map<string, { colors: string[]; look: Look }>();
  lit.set(map, all);
  const was = all.get(id)?.colors ?? [];
  const colors = [...new Set(glows.map((g) => g.color))];
  // Layers are reused by place, so the light moving from road to road under the mouse only changes a color.
  colors.forEach((color, i) => {
    const layer = `${source}-${i}`;
    if (!map.getLayer(layer)) {
      map.addLayer({ id: layer, type: "heatmap", source, filter: ["==", ["get", "c"], color], paint: heat(color, light, look) } as LayerSpecification, before);
    } else if (was[i] !== color) {
      map.setFilter(layer, ["==", ["get", "c"], color]);
      map.setPaintProperty(layer, "heatmap-color", heat(color, light, look)["heatmap-color"] as never);
    }
  });
  for (let i = colors.length; i < was.length; i++) if (i > 0 && map.getLayer(`${source}-${i}`)) map.removeLayer(`${source}-${i}`);
  all.set(id, { colors: colors.length ? colors : was.slice(0, 1), look });
}

/** Lights already on, for a light or a dark map. */
function repaintGlow(map: MLMap, light: boolean) {
  for (const [id, { colors, look }] of lit.get(map) ?? []) {
    colors.forEach((color, i) => {
      const layer = `glow-${id}-${i}`;
      if (map.getLayer(layer)) for (const [k, v] of Object.entries(heat(color, light, look))) map.setPaintProperty(layer, k as "heatmap-opacity", v as never);
    });
  }
}

/** The dark gap that keeps the road's color apart from its light. */
const EDGE = "#0a0c10";
const LIGHT_MAP_EDGE = "#1d232b";
const CORE = "#fffaea";

/** Spots' and day routes' roads, and the picked one's extra weight. Below the names; their light is setGlow's. */
export function spotRoadLayers(score: ExpressionSpecification): LayerSpecification[] {
  const none = ["==", ["get", "id"], ""] as FilterSpecification;
  const color = ["case", ["has", "score"], score, ["get", "color"]] as unknown as ExpressionSpecification;
  const line = (id: string, paint: Paint, filter: FilterSpecification) => ({ id, type: "line", source: "public-spots", layout: round, paint, filter }) as LayerSpecification;
  const road = ["==", ["geometry-type"], "LineString"] as unknown as FilterSpecification;
  return [
    line("ps-edge", { "line-color": EDGE, "line-width": byZoom(Z, [4, 7, 12]) }, road),
    line("ps-line", { "line-color": color, "line-width": byZoom(Z, [2.4, 4.4, 8]) }, road),
    line("ps-focus-line", { "line-color": EDGE, "line-width": byZoom(Z, [5.5, 9.5, 16]) }, none),
    line("ps-focus-line-top", { "line-color": color, "line-width": byZoom(Z, [3.5, 6.5, 12]) }, none),
    line("ps-focus-core", { "line-color": CORE, "line-width": byZoom(Z, [0.8, 1.6, 3]), "line-opacity": 0.9 }, none),
  ];
}

/** Repaint the lights and the spots' edges for a light or dark map; the theme's own layers don't include them. */
export function paintSpotLight(map: MLMap, light: boolean) {
  repaintGlow(map, light);
  for (const id of ["ps-edge", "ps-focus-line"]) if (map.getLayer(id)) map.setPaintProperty(id, "line-color", light ? LIGHT_MAP_EDGE : EDGE);
}

// ---- The light that runs along a road ----

const RUN = "road-light";
/** The light's trail and speed, in screen pixels, and how long one road may take. */
const TRAIL_PX = 130;
const PX_PER_MS = 0.75;
const MIN_MS = 500;
const MAX_MS = 1500;

export function addRunLight(map: MLMap, before?: string) {
  map.addSource(RUN, { type: "geojson", lineMetrics: true, tolerance: 0.2, data: { type: "FeatureCollection", features: [] } });
  const fade = (c: string) => ["interpolate", ["linear"], ["line-progress"], 0, `rgba(${c}, 0)`, 0.7, `rgba(${c}, 0.55)`, 1, `rgba(${c}, 1)`] as unknown as ExpressionSpecification;
  map.addLayer({ id: "run-glow", type: "line", source: RUN, layout: round, paint: { "line-gradient": fade("255, 244, 214"), "line-width": byZoom(Z, [12, 18, 28]), "line-blur": byZoom(Z, [10, 14, 22]), "line-opacity": 0.8 } }, before);
  map.addLayer({ id: "run-core", type: "line", source: RUN, layout: round, paint: { "line-gradient": fade("255, 255, 255"), "line-width": byZoom(Z, [2.5, 4, 7]) } }, before);
}

/** The stretch of a line between two distances along it. */
export function stretch(coords: LL[], cum: number[], a: number, b: number): LL[] {
  const out: LL[] = [pointAt(coords, cum, a)];
  for (let i = 0; i < coords.length; i++) if (cum[i] > a && cum[i] < b) out.push(coords[i]);
  out.push(pointAt(coords, cum, b));
  return out;
}

/** Runs one light along each line in turn, once. Returns a way to put it out. */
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
    // The light runs off the end, so its trail follows it out instead of stopping short.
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
