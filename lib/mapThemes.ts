import type { StyleSpecification, LayerSpecification, ExpressionSpecification, Map as MLMap, SourceSpecification } from "maplibre-gl";
import { baseStyle, roadLayers, roadLineColor, scoreRamp, VECTOR_BASE_LAYERS } from "./mapStyle";

// Map styles (11.63, redrawn in plan 71). Each repaints the base style, and each
// is meant to be told apart at a glance. "dusk" is the default (plan 21).
// The choice is kept on the device only; one that no longer exists shows Dusk.
export type MapTheme = "relief" | "night" | "golden" | "snow" | "moonlight" | "neon" | "atlas" | "trail" | "daylight" | "dusk";

/** The styles in the picker, in order. */
export const MAP_STYLES: { id: MapTheme; label: string }[] = [
  { id: "dusk", label: "Dusk" },
  { id: "daylight", label: "Daylight" },
  { id: "snow", label: "First Snow" },
  { id: "night", label: "Night" },
  { id: "relief", label: "Relief" },
  { id: "golden", label: "Golden Hour" },
  { id: "moonlight", label: "Moonlight" },
  { id: "neon", label: "Soft Neon" },
  { id: "atlas", label: "Road Atlas" },
  { id: "trail", label: "Trail Map" },
];
export const DEFAULT_MAP_STYLE: MapTheme = "dusk";
const KEY = "sl-map-style";

export function savedMapStyle(): MapTheme {
  try {
    const kept = localStorage.getItem(KEY) as MapTheme | null;
    return kept && MAP_STYLES.some((m) => m.id === kept) ? kept : DEFAULT_MAP_STYLE;
  } catch {
    return DEFAULT_MAP_STYLE;
  }
}

/**
 * The app's colors follow the map style (plan 22): html[data-map] picks the set
 * in globals.css, and the phone's status bar color follows the top bar.
 */
export function showMapStyle(t: MapTheme, satellite = false) {
  // The early script in layout.tsx sets these before the page shows; the
  // status bar color is set here, once the page has its theme-color tag.
  // Satellite photos are dark, so they get the dark app; light maps a light one (plan 24).
  const html = document.documentElement;
  html.dataset.map = satellite ? "satellite" : t;
  html.classList.toggle("light-ui", !satellite && isLightMap(t));
  const top = getComputedStyle(html).getPropertyValue("--top").trim();
  if (top) document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", top));
}

/** Satellite photos over the map (plan 23): kept on the device like the style. */
const SAT_KEY = "sl-satellite";
export function savedSatellite(): boolean {
  try {
    return localStorage.getItem(SAT_KEY) === "1";
  } catch {
    return false;
  }
}
export function saveSatellite(on: boolean) {
  try {
    if (on) localStorage.setItem(SAT_KEY, "1");
    else localStorage.removeItem(SAT_KEY);
  } catch {
    // Storage blocked: lasts until the page closes.
  }
}

/** Opens the Map look sheet from anywhere on a map page (the You menu, Settings). */
export const OPEN_MAP_LOOK = "sl-map-look";
export const openMapLook = () => window.dispatchEvent(new Event(OPEN_MAP_LOOK));

/** The name for what the map shows now, for menus. */
export const mapLookName = (t: MapTheme, satellite: boolean) =>
  satellite ? "Satellite" : MAP_STYLES.find((m) => m.id === t)?.label ?? "Dusk";

export function saveMapStyle(t: MapTheme) {
  try {
    localStorage.setItem(KEY, t);
  } catch {
    // Storage blocked: the style lasts until the page closes.
  }
}

/** Base roads that get a thin edge in styles that ask for one, so white roads show on pale land. */
const EDGED = ["road-minor", "road-mid", "road-major", "road-highway"];
const edgeId = (id: string) => `${id}-edge`;

/** `part` of the way from one #rrggbb color to another. */
const blend = (from: string, to: string, part: number) =>
  "#" + [1, 3, 5].map((i) => {
    const a = parseInt(from.slice(i, i + 2), 16);
    return Math.round(a + (parseInt(to.slice(i, i + 2), 16) - a) * part).toString(16).padStart(2, "0");
  }).join("");

/** A style's own few colors, for its swatch in the Map look sheet (plan 95). */
export function lookColors(id: MapTheme | "satellite") {
  const scored = "#f5922a";
  if (id === "satellite") return { land: "#4d5a3f", forest: "#2f4030", water: "#1c3b50", road: "#a3a596", scored };
  const over = SPECS[id].over;
  const of = (layer: string, prop: string) => over[layer][prop] as string;
  // The four whose look is in their hills show the light on them; the rest, their green.
  const lit = SPECS[id].shade?.["hillshade-highlight-color"] as string | undefined;
  const land = of("ground", "background-color");
  const forest = lit && ["golden", "moonlight", "neon", "relief"].includes(id) ? blend(land, lit, 0.55) : of("park", "fill-color");
  return { land, forest, water: of("water", "fill-color"), road: of("road-highway", "line-color"), scored };
}

/** Which base layers show with the satellite switch. Hill shading hides over the photos. */
export function baseVisibility(satellite: boolean): Record<string, boolean> {
  const out: Record<string, boolean> = { "imagery-world": satellite, "imagery-far": satellite, imagery: satellite, hillshade: !satellite };
  for (const id of [...VECTOR_BASE_LAYERS, ...EDGED.map(edgeId)]) out[id] = !satellite;
  return out;
}

type Paint = Record<string, unknown>;
const DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

interface Spec {
  over: Record<string, Paint>;
  /** Paint for every label (place, road, landmark names). */
  text?: Paint;
  /** Labels with their own color, over `text`. */
  labels?: Record<string, Paint>;
  /** Edge color for each base road. */
  edges?: Record<string, string>;
  shade?: Paint;
}

/** Water and park names in their own colors: water, its halo, big parks, then forests. */
const landLabels = (water: string, halo: string, park: string, forest: string): Record<string, Paint> => ({
  "water-names": { "text-color": water, "text-halo-color": halo },
  "park-natpark": { "text-color": park }, "park-national": { "text-color": park }, "park-state": { "text-color": park },
  "park-forest": { "text-color": forest }, "park-wild": { "text-color": forest },
});

const SPECS: Record<MapTheme, Spec> = {
  // Night: true black, nothing but the roads. No hills, so nothing extra to download, and black pixels rest on phone screens.
  night: {
    over: {
      ground: { "background-color": "#000000" },
      residential: { "fill-color": "#0a0b0d" },
      wood: { "fill-color": "#07100b" },
      wetland: { "fill-color": "#07100f" },
      park: { "fill-color": "#0a1710", "fill-opacity": 0.9 },
      "park-outline": { "line-color": "#2f5a40", "line-opacity": 0.5 },
      water: { "fill-color": "#0c2138" },
      waterway: { "line-color": "#17395a" },
      boundary: { "line-color": "#3b4049" },
      "road-minor": { "line-color": "#1b1e23" },
      "road-mid": { "line-color": "#2c3037" },
      "road-major": { "line-color": "#424851" },
      "road-highway": { "line-color": "#666d79" },
    },
    text: { "text-color": "#d6dae1", "text-halo-color": "#000000" },
    labels: landLabels("#6ea6d6", "#061524", "#7cc28b", "#6aa578"),
  },
  // Relief: a model of the land in grey clay. Only the hills and the water have any say.
  relief: {
    over: {
      ground: { "background-color": "#26272a" },
      residential: { "fill-color": "#2a2b2f" },
      wood: { "fill-color": "#26272a" },
      wetland: { "fill-color": "#26272a" },
      park: { "fill-color": "#292c2d", "fill-opacity": 0.9 },
      "park-outline": { "line-color": "#6d757c", "line-opacity": 0.5 },
      water: { "fill-color": "#10181f" },
      waterway: { "line-color": "#2b3b49" },
      boundary: { "line-color": "#63676e" },
      "road-minor": { "line-color": "#36383c" },
      "road-mid": { "line-color": "#4a4d52" },
      "road-major": { "line-color": "#5f6369" },
      "road-highway": { "line-color": "#7d8188" },
    },
    text: { "text-color": "#e4e5e8", "text-halo-color": "#141517" },
    labels: landLabels("#8fb0c9", "#0c1218", "#b9c3bd", "#a3ada7"),
    shade: { "hillshade-exaggeration": 0.75, "hillshade-shadow-color": "#000000", "hillshade-highlight-color": "#9a9da3", "hillshade-accent-color": "#0e0f11" },
  },
  // Road Atlas: the one from the glovebox. White paper, yellow towns, blue interstates, red highways, and no hills, as printed.
  atlas: {
    over: {
      ground: { "background-color": "#fdfaf0" },
      residential: { "fill-color": "#f8e6a6" },
      wood: { "fill-color": "#edf2dc" },
      wetland: { "fill-color": "#e2eee6" },
      park: { "fill-color": "#cfe5b4", "fill-opacity": 0.9 },
      "park-outline": { "line-color": "#5f9a45", "line-opacity": 0.5 },
      water: { "fill-color": "#b5dcef" },
      waterway: { "line-color": "#86bfdd" },
      boundary: { "line-color": "#9a7fa3" },
      "road-minor": { "line-color": "#d8cfba" },
      "road-mid": { "line-color": "#a2977f" },
      "road-major": { "line-color": "#d2402f" },
      "road-highway": { "line-color": "#2458a8" },
    },
    text: { "text-color": "#25221d", "text-halo-color": "#fffdf6" },
    labels: landLabels("#1f6796", "#dff0f8", "#2f7030", "#3f7a42"),
  },
  // Soft Neon: a city night in indigo. Electric water and freeways, violet hills, scored roads that glow.
  neon: {
    over: {
      ground: { "background-color": "#110d29" },
      residential: { "fill-color": "#19133a" },
      wood: { "fill-color": "#150f33" },
      wetland: { "fill-color": "#121538" },
      park: { "fill-color": "#1b1444", "fill-opacity": 0.9 },
      "park-outline": { "line-color": "#d05be0", "line-opacity": 0.5 },
      water: { "fill-color": "#0a2f55" },
      waterway: { "line-color": "#1c8fc4" },
      boundary: { "line-color": "#6b55b8" },
      "road-minor": { "line-color": "#2a2154" },
      "road-mid": { "line-color": "#3d3078" },
      "road-major": { "line-color": "#5a469f" },
      "road-highway": { "line-color": "#38c6dd", "line-opacity": 0.6 },
    },
    text: { "text-color": "#efe6ff", "text-halo-color": "#0d0920" },
    labels: landLabels("#58d0f2", "#071f3a", "#e29bf0", "#b98ae0"),
    shade: { "hillshade-exaggeration": 0.5, "hillshade-shadow-color": "#04020f", "hillshade-highlight-color": "#5b41a8", "hillshade-accent-color": "#0d0824" },
  },
  // Golden Hour: the last light. Valleys gone to blue shadow, and the sun still on the ridges.
  golden: {
    over: {
      ground: { "background-color": "#272a3a" },
      residential: { "fill-color": "#2f3142" },
      wood: { "fill-color": "#2a2d38" },
      wetland: { "fill-color": "#272f3d" },
      park: { "fill-color": "#2e303a", "fill-opacity": 0.9 },
      "park-outline": { "line-color": "#a58a5c", "line-opacity": 0.5 },
      water: { "fill-color": "#1d4470" },
      waterway: { "line-color": "#2f5a80" },
      boundary: { "line-color": "#6f6672" },
      "road-minor": { "line-color": "#393641" },
      "road-mid": { "line-color": "#514b56" },
      "road-major": { "line-color": "#6b6269" },
      "road-highway": { "line-color": "#8d8082" },
    },
    text: { "text-color": "#f7e8d2", "text-halo-color": "#1a1820" },
    labels: landLabels("#94bfe2", "#112740", "#dcc48c", "#c0ad83"),
    shade: { "hillshade-exaggeration": 0.5, "hillshade-shadow-color": "#0a0d24", "hillshade-highlight-color": "#c08f5e", "hillshade-accent-color": "#161a30" },
  },
  // First Snow: white hills in blue shadow, ice blue water, roads ploughed clean.
  snow: {
    over: {
      ground: { "background-color": "#f5f8fb" },
      residential: { "fill-color": "#e8edf3" },
      wood: { "fill-color": "#dde8ea" },
      wetland: { "fill-color": "#d9e8ee" },
      park: { "fill-color": "#d2e4e2", "fill-opacity": 0.8 },
      "park-outline": { "line-color": "#6fa096", "line-opacity": 0.5 },
      water: { "fill-color": "#9fc8e4" },
      waterway: { "line-color": "#82b4d6" },
      boundary: { "line-color": "#8f9bab" },
      "road-minor": { "line-color": "#ffffff" },
      "road-mid": { "line-color": "#ffffff" },
      "road-major": { "line-color": "#e3eaf2" },
      "road-highway": { "line-color": "#c3d0df" },
    },
    edges: { "road-minor": "#d3dbe5", "road-mid": "#bcc8d6", "road-major": "#9dadc0", "road-highway": "#7890ab" },
    text: { "text-color": "#24303e", "text-halo-color": "#ffffff" },
    labels: landLabels("#1e6190", "#d8eaf6", "#2c6a5c", "#3b7266"),
    shade: { "hillshade-exaggeration": 0.55, "hillshade-shadow-color": "#6b86a8", "hillshade-highlight-color": "#ffffff", "hillshade-accent-color": "#7f97b5" },
  },
  // Moonlight: navy hills, silver on the ridges, and the moon on the water.
  moonlight: {
    over: {
      ground: { "background-color": "#141d33" },
      residential: { "fill-color": "#1a2440" },
      wood: { "fill-color": "#14203a" },
      wetland: { "fill-color": "#16243f" },
      park: { "fill-color": "#182544", "fill-opacity": 0.9 },
      "park-outline": { "line-color": "#7f97cc", "line-opacity": 0.5 },
      water: { "fill-color": "#3a5a8c" },
      waterway: { "line-color": "#4a6ea6" },
      boundary: { "line-color": "#56658c" },
      "road-minor": { "line-color": "#26314e" },
      "road-mid": { "line-color": "#38466a" },
      "road-major": { "line-color": "#4f5f88" },
      "road-highway": { "line-color": "#7384ad" },
    },
    text: { "text-color": "#e3ebfa", "text-halo-color": "#0c1326" },
    labels: landLabels("#d3e2fb", "#22395f", "#a9bfe8", "#93a8d2"),
    shade: { "hillshade-exaggeration": 0.55, "hillshade-shadow-color": "#03060f", "hillshade-highlight-color": "#a9b9d8", "hillshade-accent-color": "#0a1022" },
  },
  // Trail Map: the park brochure. Sage hills you can almost feel, deep green forest, brown roads.
  trail: {
    over: {
      ground: { "background-color": "#e6e6cf" },
      residential: { "fill-color": "#e2dcc4" },
      wood: { "fill-color": "#b7cd9a" },
      wetland: { "fill-color": "#bcd8c4" },
      park: { "fill-color": "#a9c688", "fill-opacity": 0.85 },
      "park-outline": { "line-color": "#4d7f35", "line-opacity": 0.5 },
      water: { "fill-color": "#7fb6d3" },
      waterway: { "line-color": "#5a9cc0" },
      boundary: { "line-color": "#7d7060" },
      "road-minor": { "line-color": "#cfc3a3" },
      "road-mid": { "line-color": "#a58a63" },
      "road-major": { "line-color": "#805a36" },
      "road-highway": { "line-color": "#523821" },
    },
    text: { "text-color": "#2a2116", "text-halo-color": "#f3f1e0" },
    labels: landLabels("#0f5078", "#c4dfec", "#2b5a22", "#35622d"),
    shade: { "hillshade-exaggeration": 0.5, "hillshade-shadow-color": "#6d7550", "hillshade-highlight-color": "#fffff2", "hillshade-accent-color": "#78805a" },
  },
  // Daylight: a bright phone map. Pale warm land, fresh greens, sky blue water, white roads.
  daylight: {
    over: {
      ground: { "background-color": "#f7f3ea" },
      residential: { "fill-color": "#efebe2" },
      wood: { "fill-color": "#d3e9c0" },
      wetland: { "fill-color": "#cde8d6" },
      park: { "fill-color": "#c2e5a8", "fill-opacity": 0.8 },
      "park-outline": { "line-color": "#79b25f", "line-opacity": 0.5 },
      water: { "fill-color": "#93d3f3" },
      waterway: { "line-color": "#7cc5ec" },
      boundary: { "line-color": "#a8a29a" },
      "road-minor": { "line-color": "#ffffff" },
      "road-mid": { "line-color": "#ffffff" },
      "road-major": { "line-color": "#fff6d8" },
      "road-highway": { "line-color": "#fbe7b4" },
    },
    edges: { "road-minor": "#ddd7cb", "road-mid": "#cfc8ba", "road-major": "#d3c8a4", "road-highway": "#d2b673" },
    text: { "text-color": "#3a3d42", "text-halo-color": "#ffffff" },
    labels: {
      "water-names": { "text-color": "#1f6a99", "text-halo-color": "#d5effb" },
      "park-natpark": { "text-color": "#2f7a35" }, "park-national": { "text-color": "#2f7a35" }, "park-state": { "text-color": "#2f7a35" },
      "park-forest": { "text-color": "#3f7d45" }, "park-wild": { "text-color": "#3f7d45" },
    },
    shade: { "hillshade-exaggeration": 0.25, "hillshade-shadow-color": "#8f9b7c", "hillshade-highlight-color": "#ffffff", "hillshade-accent-color": "#97a085" },
  },
  // Dusk: the same map with the lights down. Soft charcoal land, deep greens, rich blue water.
  // Interstates are plain grey (plan 30): tan read as yellow next to the scored roads.
  dusk: {
    over: {
      ground: { "background-color": "#2a2d33" },
      residential: { "fill-color": "#30343a" },
      wood: { "fill-color": "#263c31" },
      wetland: { "fill-color": "#253d3b" },
      park: { "fill-color": "#284833", "fill-opacity": 0.8 },
      "park-outline": { "line-color": "#5f9c6c", "line-opacity": 0.5 },
      water: { "fill-color": "#17466b" },
      waterway: { "line-color": "#2a6590" },
      boundary: { "line-color": "#6d727b" },
      "road-minor": { "line-color": "#41464e" },
      "road-mid": { "line-color": "#545a64" },
      "road-major": { "line-color": "#69707b" },
      "road-highway": { "line-color": "#80848b" },
    },
    text: { "text-color": "#e6e8ec", "text-halo-color": "#1c1e22" },
    labels: {
      "water-names": { "text-color": "#8fc9ee", "text-halo-color": "#0f3350" },
      "park-natpark": { "text-color": "#97dba3" }, "park-national": { "text-color": "#97dba3" }, "park-state": { "text-color": "#97dba3" },
      "park-forest": { "text-color": "#86c493" }, "park-wild": { "text-color": "#86c493" },
    },
    shade: { "hillshade-exaggeration": 0.4, "hillshade-shadow-color": "#0c0e11", "hillshade-highlight-color": "#5c6573", "hillshade-accent-color": "#15181c" },
  },
};

/** Light themes need dark road names. */
// Also listed, with every style, in the early script in app/layout.tsx (a test keeps them the same).
const LIGHT: MapTheme[] = ["atlas", "trail", "daylight", "snow"];
export const isLightMap = (t: MapTheme) => LIGHT.includes(t);
/**
 * Light maps (plan 28): the dark violet low end stood out more on cream than the
 * best roads did. Here low scores are pale and fade back, and the top end is a
 * deeper amber that reads on a light map. Still light to dark with the score,
 * and the badges keep the usual colors.
 */
const LIGHT_STOPS: [number, string][] = [[35, "#cdbde6"], [50, "#e3a0cf"], [60, "#ee7a90"], [70, "#f2803a"], [80, "#f0a000"]];
/** The outline on light maps: the road's own color, darker. One grey for all of them looked like dirt. */
const LIGHT_EDGE: [number, string][] = [[35, "#a48fc8"], [50, "#b8679f"], [60, "#bd4560"], [70, "#b5500f"], [80, "#a86a00"]];
/** Soft Neon's roads: the same order of colors, lit up, so the low ones don't sink into the indigo. */
const NEON_STOPS: [number, string][] = [[35, "#6a45e8"], [50, "#b83ad6"], [60, "#f5438f"], [70, "#ff8a3c"], [80, "#ffe14f"]];
const byScore = (stops: [number, string][]) =>
  ["interpolate", ["linear"], ["get", "score"], ...stops.flat()] as unknown as ExpressionSpecification;

/** A base road again, a little wider, to sit under it as its edge. */
function edgeLayer(road: LayerSpecification, color: string): LayerSpecification {
  const paint = (road as { paint: Paint }).paint;
  const [op, curve, zoom, z1, w1, z2, w2, z3, w3] = paint["line-width"] as [string, unknown, unknown, number, number, number, number, number, number];
  return { ...road, id: edgeId(road.id), paint: { "line-color": color, "line-width": [op, curve, zoom, z1, w1 + 0.4, z2, w2 + 1.2, z3, w3 + 2] } } as LayerSpecification;
}

// Hills from state zoom (plan 54): zoomed out to the whole country the shading
// was barely visible but cost a phone about 770 KB of elevation pictures on
// every first visit. It fades in from zoom 5 to 6; below 5 no tiles load.
const SHADE_FROM = 5;
function hillshadeLayer(shade: Record<string, unknown>): LayerSpecification {
  const full = (shade["hillshade-exaggeration"] as number | undefined) ?? 0.5;
  return {
    id: "hillshade", type: "hillshade", source: "dem", minzoom: SHADE_FROM,
    paint: { ...shade, "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], SHADE_FROM, 0, SHADE_FROM + 1, full] },
  } as LayerSpecification;
}

/** The base map in a theme. */
export function themedStyle(style: StyleSpecification, t: MapTheme): StyleSpecification {
  const spec = SPECS[t];
  const sources: StyleSpecification["sources"] = { ...style.sources };
  if (spec.shade) sources.dem = { type: "raster-dem", tiles: [DEM], tileSize: 256, maxzoom: 15, encoding: "terrarium", attribution: "Terrain: Mapzen, AWS Open Data" };
  const layers: LayerSpecification[] = [];
  for (const l of style.layers) {
    // Hills under the water and roads.
    if (l.id === "waterway" && spec.shade) layers.push(hillshadeLayer(spec.shade));
    // Every edge goes under every road, so crossings look joined.
    if (l.id === EDGED[0] && spec.edges) {
      for (const r of style.layers) if (spec.edges[r.id]) layers.push(edgeLayer(r, spec.edges[r.id]));
    }
    // A National Park's fill and edge take the color its name has in this style (plan 171).
    const green = spec.labels?.["park-natpark"]?.["text-color"];
    const own: Paint = !green ? {} : l.id === "natpark" ? { "fill-color": green } : l.id === "natpark-line" ? { "line-color": green } : {};
    const paint = { ...(l as { paint?: Paint }).paint, ...own, ...spec.over[l.id], ...(l.type === "symbol" ? { ...spec.text, ...spec.labels?.[l.id] } : {}) };
    layers.push({ ...l, paint } as LayerSpecification);
  }
  return { ...style, sources, layers };
}

/** The score colors a theme's roads are drawn in. */
export const themedScoreRamp = (t: MapTheme): ExpressionSpecification =>
  LIGHT.includes(t) ? byScore(LIGHT_STOPS) : t === "neon" ? byScore(NEON_STOPS) : scoreRamp;

/** The scored roads in a theme. */
export function themedRoadLayers(base: LayerSpecification[], t: MapTheme): LayerSpecification[] {
  if (t === "night") return base;
  const width = (a: number, b: number, c: number): ExpressionSpecification =>
    ["interpolate", ["linear"], ["zoom"], 6, a, 10, b, 15, c] as ExpressionSpecification;
  const recolor = (l: LayerSpecification, p: Paint) => ({ ...l, paint: { ...(l as { paint?: Paint }).paint, ...p } }) as LayerSpecification;
  const out: LayerSpecification[] = [];
  for (const l of base) {
    let layer = l;
    if (t === "neon" && l.id === "sl-casing") {
      // A gentle glow in the road's own color.
      out.push({
        id: "sl-glow", type: "line", source: "roads",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": byScore(NEON_STOPS), "line-width": width(8, 12, 20), "line-blur": width(6, 9, 14), "line-opacity": 0.45 },
      } as LayerSpecification);
      layer = recolor(l, { "line-color": "#0d0a16" });
    }
    if (t === "neon" && (l.id === "sl-line" || l.id === "sl-far")) layer = recolor(l, { "line-color": roadLineColor(NEON_STOPS) });
    if (t === "neon" && l.id === "sl-selected") layer = recolor(l, { "line-color": byScore(NEON_STOPS) });
    if (LIGHT.includes(t) && l.id === "sl-casing") layer = recolor(l, { "line-color": byScore(LIGHT_EDGE), "line-opacity": 0.9 });
    if (LIGHT.includes(t) && (l.id === "sl-line" || l.id === "sl-far")) layer = recolor(l, { "line-color": roadLineColor(LIGHT_STOPS) });
    if (LIGHT.includes(t) && l.id === "sl-selected") layer = recolor(l, { "line-color": byScore(LIGHT_STOPS) });
    // White around the open road disappears on snow and paper.
    if (LIGHT.includes(t) && l.id === "sl-selected-casing") layer = recolor(l, { "line-color": "#1d232b" });
    if (LIGHT.includes(t) && (l.id === "sl-names" || l.id === "sl-end-names")) layer = recolor(l, { "text-color": "#1d232b", "text-halo-color": "#f6f4ee" });
    out.push(layer);
    if (t === "atlas" && l.id === "sl-line") {
      // The old atlas mark for a scenic route: green dots beside the road.
      out.push({
        id: "sl-scenic", type: "line", source: "roads", minzoom: 7,
        filter: [">=", ["get", "score"], 70],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#2f8f3a", "line-width": width(2, 3, 4), "line-dasharray": [0, 2], "line-offset": width(4, 6, 10) },
      } as LayerSpecification);
    }
  }
  return out;
}

type AnyLayer = LayerSpecification & { paint?: Paint };

/**
 * Switch a live map from one style to another without rebuilding it: adds or
 * removes the style's extra layers and repaints the rest. Spots, heads-ups and
 * picks keep their own layers untouched.
 */
export function applyTheme(map: MLMap, from: MapTheme, to: MapTheme) {
  if (from === to) return;
  const base = baseStyle();
  const roads = roadLayers();
  const a = [...themedStyle(base, from).layers, ...themedRoadLayers(roads, from)] as AnyLayer[];
  const bStyle = themedStyle(base, to);
  const b = [...bStyle.layers, ...themedRoadLayers(roads, to)] as AnyLayer[];
  for (const [id, src] of Object.entries(bStyle.sources)) if (!map.getSource(id)) map.addSource(id, src as SourceSpecification);
  const inB = new Set(b.map((l) => l.id));
  for (const l of a) if (!inB.has(l.id) && map.getLayer(l.id)) map.removeLayer(l.id);
  const before = new Map(a.map((l) => [l.id, l]));
  b.forEach((l, i) => {
    if (!map.getLayer(l.id)) {
      // Put a new layer just under the next one in the style that's already there.
      const next = b.slice(i + 1).find((n) => map.getLayer(n.id));
      map.addLayer(l, next?.id);
      return;
    }
    const old = before.get(l.id)?.paint ?? {};
    const now = l.paint ?? {};
    for (const key of new Set([...Object.keys(old), ...Object.keys(now)])) {
      if (JSON.stringify(old[key]) !== JSON.stringify(now[key])) map.setPaintProperty(l.id, key as Parameters<MLMap["setPaintProperty"]>[1], now[key] as Parameters<MLMap["setPaintProperty"]>[2]);
    }
  });
}
