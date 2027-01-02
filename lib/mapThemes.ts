import type { StyleSpecification, LayerSpecification, ExpressionSpecification, Map as MLMap, SourceSpecification } from "maplibre-gl";
import { baseStyle, roadLayers, roadLineColor, VECTOR_BASE_LAYERS } from "./mapStyle";

// Map styles (11.63, redrawn in plans 71 and 183). Each repaints the base style, and each
// is meant to be told apart at a glance. "dusk" is the default (plan 21).
// The choice is kept on the device only; one that no longer exists shows Dusk.
export type MapTheme = "relief" | "night" | "golden" | "snow" | "neon" | "atlas" | "trail" | "daylight" | "dusk";

/** The styles in the picker, in order. */
export const MAP_STYLES: { id: MapTheme; label: string }[] = [
  { id: "dusk", label: "Dusk" },
  { id: "daylight", label: "Daylight" },
  { id: "snow", label: "First Snow" },
  { id: "night", label: "Night" },
  { id: "relief", label: "Relief" },
  { id: "golden", label: "Golden Hour" },
  { id: "neon", label: "Soft Neon" },
  { id: "atlas", label: "Road Atlas" },
  { id: "trail", label: "Trail Map" },
];
export const DEFAULT_MAP_STYLE: MapTheme = "dusk";
const KEY = "sl-map-style";

export function savedMapStyle(): MapTheme {
  try {
    const was = localStorage.getItem(KEY);
    const kept = (was === "moonlight" ? "night" : was) as MapTheme | null; // one map since plan 183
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
  // Those colored by height show a mountain; those whose look is in their hills, the light on them; the rest, their green.
  const lit = SPECS[id].shade?.["hillshade-highlight-color"] as string | undefined;
  const land = of("ground", "background-color");
  const forest = SPECS[id].heights?.at(-3)?.[1] ?? (lit && ["golden", "night", "neon"].includes(id) ? blend(land, lit, 0.55) : of("park", "fill-color"));
  return { land, forest, water: of("water", "fill-color"), road: of("road-highway", "line-color"), scored };
}

/** Which base layers show with the satellite switch. Hill shading hides over the photos. */
export function baseVisibility(satellite: boolean): Record<string, boolean> {
  const out: Record<string, boolean> = { "imagery-world": satellite, "imagery-far": satellite, imagery: satellite, hillshade: !satellite, heights: !satellite };
  for (const id of [...VECTOR_BASE_LAYERS, ...EDGED.map(edgeId)]) out[id] = !satellite;
  return out;
}

type Paint = Record<string, unknown>;
const DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

/** A road's color at each score, low to high. */
type Stops = [number, string][];

interface Spec {
  over: Record<string, Paint>;
  /** Paint for every label (place, road, landmark names). */
  text?: Paint;
  /** Labels with their own color, over `text`. */
  labels?: Record<string, Paint>;
  /** Edge color for each base road. */
  edges?: Record<string, string>;
  shade?: Paint;
  /** Land colored by its height in meters, from the same tiles as the hills. */
  heights?: [number, string][];
  /** Score colors for its roads. Light maps share LIGHT_STOPS. */
  ramp?: Stops;
}

/** Water and park names in their own colors: water, its halo, big parks, then forests. */
const landLabels = (water: string, halo: string, park: string, forest: string): Record<string, Paint> => ({
  "water-names": { "text-color": water, "text-halo-color": halo },
  "park-natpark": { "text-color": park }, "park-national": { "text-color": park }, "park-state": { "text-color": park },
  "park-forest": { "text-color": forest }, "park-wild": { "text-color": forest },
});

/**
 * Light maps (plan 28): the dark violet low end stood out more on cream than the
 * best roads did. Here low scores are pale and fade back, and the top end is a
 * deeper amber that reads on a light map. Still light to dark with the score,
 * and the badges keep the usual colors.
 */
const LIGHT_STOPS: Stops = [[35, "#cdbde6"], [50, "#e3a0cf"], [60, "#ee7a90"], [70, "#f2803a"], [80, "#f0a000"]];
/** The outline on light maps: the road's own color, darker. One grey for all of them looked like dirt. */
const LIGHT_EDGE: Stops = [[35, "#a48fc8"], [50, "#b8679f"], [60, "#bd4560"], [70, "#b5500f"], [80, "#a86a00"]];
/** Dusk and Night: the usual colors with the low ones lifted, so a 40 doesn't sink into dark land (plan 183). */
const DARK_STOPS: Stops = [[35, "#6b43ad"], [50, "#ae3c98"], [60, "#dd4f6c"], [70, "#f5823c"], [80, "#fbd44c"]];
/** Golden Hour and Relief have more color in the land, so their roads are stronger still. */
const RICH_STOPS: Stops = [[35, "#8a4fc0"], [50, "#c8459f"], [60, "#ee5573"], [70, "#ff8c40"], [80, "#ffe058"]];
/** Soft Neon's roads: the same order of colors, lit up, so the low ones don't sink into the indigo. */
const NEON_STOPS: Stops = [[35, "#6a45e8"], [50, "#b83ad6"], [60, "#f5438f"], [70, "#ff8a3c"], [80, "#ffe14f"]];

const SPECS: Record<MapTheme, Spec> = {
  // Dusk: the same map with the lights down. Soft charcoal land, deep greens, rich blue water.
  // Interstates are plain grey (plan 30): tan read as yellow next to the scored roads.
  dusk: {
    over: {
      ground: { "background-color": "#272b32" },
      residential: { "fill-color": "#333840" },
      wood: { "fill-color": "#233f33" },
      wetland: { "fill-color": "#253d3b" },
      park: { "fill-color": "#264f38", "fill-opacity": 0.8 },
      "park-outline": { "line-color": "#5f9c6c", "line-opacity": 0.5 },
      water: { "fill-color": "#1a5482" },
      waterway: { "line-color": "#2b6a98" },
      boundary: { "line-color": "#6d727b" },
      "road-minor": { "line-color": "#3f454e" },
      "road-mid": { "line-color": "#58606c" },
      "road-major": { "line-color": "#737c89" },
      "road-highway": { "line-color": "#949aa4" },
    },
    text: { "text-color": "#e6e8ec", "text-halo-color": "#1c1e22" },
    labels: landLabels("#8fc9ee", "#0f3350", "#97dba3", "#86c493"),
    shade: { "hillshade-exaggeration": 0.4, "hillshade-shadow-color": "#0c0e11", "hillshade-highlight-color": "#5c6573", "hillshade-accent-color": "#15181c" },
    ramp: DARK_STOPS,
  },
  // Night: blue-black land and deep moonlit water, and the scored roads the only warm color. Roads are plain grey:
  // in blue-grey the interstates looked like rivers, and silver lakes on pure black were too harsh (plan 186).
  night: {
    over: {
      ground: { "background-color": "#0b0e14" },
      residential: { "fill-opacity": 0 },
      wood: { "fill-color": "#0d1218" },
      wetland: { "fill-color": "#0d1218" },
      park: { "fill-color": "#101820", "fill-opacity": 0.9 },
      "park-outline": { "line-color": "#4a5f7d", "line-opacity": 0.5 },
      water: { "fill-color": "#2c4a78" },
      waterway: { "line-color": "#24406a" },
      boundary: { "line-color": "#3c4657" },
      "road-minor": { "line-color": "#1d2128" },
      "road-mid": { "line-color": "#2c3037" },
      "road-major": { "line-color": "#4a4e55" },
      "road-highway": { "line-color": "#8a8d92" },
    },
    text: { "text-color": "#eaf0fb", "text-halo-color": "#06080c" },
    labels: landLabels("#b4cbee", "#14233d", "#b9cdec", "#9db2d4"),
    shade: { "hillshade-exaggeration": 0.5, "hillshade-shadow-color": "#000000", "hillshade-highlight-color": "#56688a", "hillshade-accent-color": "#020306" },
    ramp: DARK_STOPS,
  },
  // Relief: the land colored by how high it is. Deep teal lowlands, green hills, dry gold high country, pale peaks.
  // Muted on purpose: rust or bright tan hid the orange roads, and slate looked like another map (plan 188).
  // Nothing else has the land in it: teal towns and streets were patches on gold in Denver. Streets are see-through, so they suit any height (plan 189).
  relief: {
    over: {
      ground: { "background-color": "#12383c" },
      residential: { "fill-opacity": 0 },
      wood: { "fill-opacity": 0 },
      wetland: { "fill-opacity": 0 },
      park: { "fill-opacity": 0 },
      "park-outline": { "line-color": "#a8c9a4", "line-opacity": 0.5 },
      water: { "fill-color": "#2f86a0" },
      waterway: { "line-color": "#2f7486" },
      boundary: { "line-color": "#86998f" },
      "road-minor": { "line-color": "rgba(232, 236, 214, 0.12)" },
      "road-mid": { "line-color": "rgba(232, 236, 214, 0.21)" },
      "road-major": { "line-color": "rgba(232, 236, 214, 0.34)" },
      "road-highway": { "line-color": "#a8ab9d" },
    },
    text: { "text-color": "#f2f6f0", "text-halo-color": "#0a1c1f" },
    labels: landLabels("#e6f8ff", "#124454", "#d2eebc", "#bcd9ab"),
    heights: [[-50, "#0e2f38"], [80, "#124044"], [350, "#1a4f46"], [800, "#2f5547"], [1300, "#44604a"], [1900, "#5f6b46"], [2600, "#786f4b"], [3200, "#938566"], [3900, "#e4dcc8"]],
    shade: { "hillshade-exaggeration": 0.55, "hillshade-shadow-color": "#020809", "hillshade-highlight-color": "#b9c4ac", "hillshade-accent-color": "#061012" },
    ramp: RICH_STOPS,
  },
  // Golden Hour: the last light. Plum land, the sun on the ridges, and the sunset on the water.
  golden: {
    over: {
      ground: { "background-color": "#3d2833" },
      residential: { "fill-color": "#523742" },
      wood: { "fill-color": "#38262c" },
      wetland: { "fill-color": "#402d38" },
      park: { "fill-color": "#433026", "fill-opacity": 0.9 },
      "park-outline": { "line-color": "#b58a5a", "line-opacity": 0.5 },
      water: { "fill-color": "#cf8f7c" },
      waterway: { "line-color": "#9c6a62" },
      boundary: { "line-color": "#96707a" },
      "road-minor": { "line-color": "#533844" },
      "road-mid": { "line-color": "#6a4955" },
      "road-major": { "line-color": "#86616d" },
      "road-highway": { "line-color": "#ac8486" },
    },
    text: { "text-color": "#ffeadb", "text-halo-color": "#28171f" },
    labels: landLabels("#fff0e4", "#7a4440", "#f0cf96", "#d4b084"),
    shade: { "hillshade-exaggeration": 0.5, "hillshade-shadow-color": "#1c0e26", "hillshade-highlight-color": "#ec9f66", "hillshade-accent-color": "#33182a" },
    ramp: RICH_STOPS,
  },
  // Soft Neon: a city night in indigo. Electric water and freeways, violet hills, scored roads that glow.
  neon: {
    over: {
      ground: { "background-color": "#0f0b26" },
      residential: { "fill-color": "#20164a" },
      wood: { "fill-color": "#150f33" },
      wetland: { "fill-color": "#121538" },
      park: { "fill-color": "#1b1444", "fill-opacity": 0.9 },
      "park-outline": { "line-color": "#d05be0", "line-opacity": 0.5 },
      water: { "fill-color": "#0a4a7a" },
      waterway: { "line-color": "#1a7fb0" },
      boundary: { "line-color": "#6b55b8" },
      "road-minor": { "line-color": "#2c2259" },
      "road-mid": { "line-color": "#443583" },
      "road-major": { "line-color": "#7a4fc0" },
      "road-highway": { "line-color": "#3fd6ea", "line-opacity": 0.75 },
    },
    text: { "text-color": "#efe6ff", "text-halo-color": "#0d0920" },
    labels: landLabels("#58d0f2", "#071f3a", "#e29bf0", "#b98ae0"),
    shade: { "hillshade-exaggeration": 0.55, "hillshade-shadow-color": "#03010d", "hillshade-highlight-color": "#7a4cc8", "hillshade-accent-color": "#0d0824" },
    ramp: NEON_STOPS,
  },
  // Daylight: a bright phone map. Clean white land, fresh greens, sky blue water. Freeways are grey: yellow read as scored roads.
  daylight: {
    over: {
      ground: { "background-color": "#f4f5f2" },
      residential: { "fill-color": "#e6e8ea" },
      wood: { "fill-color": "#c3e4b0" },
      wetland: { "fill-color": "#bfe3d2" },
      park: { "fill-color": "#aedd92", "fill-opacity": 0.8 },
      "park-outline": { "line-color": "#5fa548", "line-opacity": 0.5 },
      water: { "fill-color": "#74c4f0" },
      waterway: { "line-color": "#63b6e6" },
      boundary: { "line-color": "#a8a29a" },
      "road-minor": { "line-color": "#ffffff" },
      "road-mid": { "line-color": "#ffffff" },
      "road-major": { "line-color": "#ffffff" },
      "road-highway": { "line-color": "#c3cad3" },
    },
    edges: { "road-minor": "#d3d6da", "road-mid": "#bfc4ca", "road-major": "#a3abb5", "road-highway": "#7d8896" },
    text: { "text-color": "#3a3d42", "text-halo-color": "#ffffff" },
    labels: landLabels("#1f6a99", "#d5effb", "#2f7a35", "#3f7d45"),
    shade: { "hillshade-exaggeration": 0.35, "hillshade-shadow-color": "#7c8c74", "hillshade-highlight-color": "#ffffff", "hillshade-accent-color": "#8a987f" },
  },
  // First Snow: white hills in blue shadow, dark winter water, spruce, and roads ploughed clean.
  snow: {
    over: {
      ground: { "background-color": "#eff5fc" },
      residential: { "fill-color": "#dfe6ef" },
      wood: { "fill-color": "#b3cdcb" },
      wetland: { "fill-color": "#c6dbe2" },
      park: { "fill-color": "#abcac4", "fill-opacity": 0.8 },
      "park-outline": { "line-color": "#6fa096", "line-opacity": 0.5 },
      water: { "fill-color": "#3f79a5" },
      waterway: { "line-color": "#6a9dc2" },
      boundary: { "line-color": "#8f9bab" },
      "road-minor": { "line-color": "#ffffff" },
      "road-mid": { "line-color": "#ffffff" },
      "road-major": { "line-color": "#e3eaf2" },
      "road-highway": { "line-color": "#a9bbd0" },
    },
    edges: { "road-minor": "#d3dbe5", "road-mid": "#bcc8d6", "road-major": "#869ab2", "road-highway": "#566f8e" },
    text: { "text-color": "#24303e", "text-halo-color": "#ffffff" },
    labels: landLabels("#123f63", "#cfe2f0", "#1f5a4c", "#2e6659"),
    shade: { "hillshade-exaggeration": 0.6, "hillshade-shadow-color": "#56779f", "hillshade-highlight-color": "#ffffff", "hillshade-accent-color": "#6f8cb0" },
  },
  // Road Atlas: the one from the glovebox. Yellowed paper, yellow towns, blue interstates, red highways, and no hills, as printed.
  atlas: {
    over: {
      ground: { "background-color": "#f4e7c3" },
      residential: { "fill-color": "#efcf78" },
      wood: { "fill-color": "#dfe2b4" },
      wetland: { "fill-color": "#d3dfc4" },
      park: { "fill-color": "#bdd699", "fill-opacity": 0.9 },
      "park-outline": { "line-color": "#5f9a45", "line-opacity": 0.5 },
      water: { "fill-color": "#97c8d8" },
      waterway: { "line-color": "#74aec4" },
      boundary: { "line-color": "#9a7fa3" },
      "road-minor": { "line-color": "#cdbd95" },
      "road-mid": { "line-color": "#96865f" },
      "road-major": { "line-color": "#c93a2a" },
      "road-highway": { "line-color": "#1f4f9c" },
    },
    text: { "text-color": "#25221d", "text-halo-color": "#fffdf6" },
    labels: landLabels("#1c5f8a", "#dff0f8", "#2a662b", "#37713b"),
  },
  // Trail Map: the park brochure, colored by height like a school atlas. Green lowlands, cream hills, white peaks, brown roads.
  trail: {
    over: {
      ground: { "background-color": "#b4d49c" },
      residential: { "fill-color": "#e8dfc2", "fill-opacity": 0.6 },
      wood: { "fill-color": "#7fae6a", "fill-opacity": 0.35 },
      wetland: { "fill-opacity": 0 },
      park: { "fill-opacity": 0 },
      "park-outline": { "line-color": "#4d7f35", "line-opacity": 0.5 },
      water: { "fill-color": "#62a8d6" },
      waterway: { "line-color": "#5a9cc0" },
      boundary: { "line-color": "#7d7060" },
      "road-minor": { "line-color": "#cfc3a3" },
      "road-mid": { "line-color": "#a58a63" },
      "road-major": { "line-color": "#805a36" },
      "road-highway": { "line-color": "#523821" },
    },
    text: { "text-color": "#2a2116", "text-halo-color": "#f3f1e0" },
    labels: landLabels("#0f4a78", "#c4dfec", "#1f4f1c", "#2b5a28"),
    heights: [[-50, "#9fcaa0"], [80, "#b4d49c"], [300, "#cbdfa4"], [700, "#e3e4b0"], [1300, "#ece0b8"], [2000, "#d9c8ae"], [2800, "#bfb2ae"], [3500, "#f6f4f3"]],
    shade: { "hillshade-exaggeration": 0.5, "hillshade-shadow-color": "#5b5a48", "hillshade-highlight-color": "#fffff2", "hillshade-accent-color": "#78705a" },
  },
};

/** Light themes need dark road names. */
// Also listed, with every style, in the early script in app/layout.tsx (a test keeps them the same).
const LIGHT: MapTheme[] = ["atlas", "trail", "daylight", "snow"];
export const isLightMap = (t: MapTheme) => LIGHT.includes(t);
const byScore = (stops: Stops) =>
  ["interpolate", ["linear"], ["get", "score"], ...stops.flat()] as unknown as ExpressionSpecification;

/** A base road again, a little wider, to sit under it as its edge. */
function edgeLayer(road: LayerSpecification, color: string): LayerSpecification {
  const paint = (road as { paint: Paint }).paint;
  const [op, curve, zoom, z1, w1, z2, w2, z3, w3] = paint["line-width"] as [string, unknown, unknown, number, number, number, number, number, number];
  return { ...road, id: edgeId(road.id), paint: { "line-color": color, "line-width": [op, curve, zoom, z1, w1 + 0.4, z2, w2 + 1.2, z3, w3 + 2] } } as LayerSpecification;
}

/** Starts to show at the first zoom, all there by the second. */
type Fade = [number, number];
// Hills from state zoom (plan 54): zoomed out to the whole country the shading
// was barely visible but cost a phone about 770 KB of elevation pictures on
// every first visit. It fades in from zoom 5 to 6; below 5 no tiles load.
const SHADE_FROM: Fade = [5, 6];
// Maps colored by height are about the height, so theirs stays out to the whole
// country (plan 185). It's gone at zoom 2.25, just above where a phone opens with
// no location, so opening the app still loads none of it there.
const HEIGHTS_FROM: Fade = [2.25, 3];
function hillshadeLayer(shade: Record<string, unknown>, [from, by]: Fade): LayerSpecification {
  const full = (shade["hillshade-exaggeration"] as number | undefined) ?? 0.5;
  return {
    id: "hillshade", type: "hillshade", source: "dem", minzoom: from,
    paint: { ...shade, "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], from, 0, by, full] },
  } as LayerSpecification;
}

/** The land's height colors, under everything. They fade in with the hills, from the lowland color the ground already is. */
function heightsLayer(stops: [number, string][]): LayerSpecification {
  const [from, by] = HEIGHTS_FROM;
  return {
    id: "heights", type: "color-relief", source: "dem", minzoom: from,
    paint: {
      "color-relief-color": ["interpolate", ["linear"], ["elevation"], ...stops.flat()],
      "color-relief-opacity": ["interpolate", ["linear"], ["zoom"], from, 0, by, 1],
    },
  } as unknown as LayerSpecification;
}

/** The base map in a theme. */
export function themedStyle(style: StyleSpecification, t: MapTheme): StyleSpecification {
  const spec = SPECS[t];
  const sources: StyleSpecification["sources"] = { ...style.sources };
  if (spec.shade) sources.dem = { type: "raster-dem", tiles: [DEM], tileSize: 256, maxzoom: 15, encoding: "terrarium", attribution: "Terrain: Mapzen, AWS Open Data" };
  const layers: LayerSpecification[] = [];
  for (const l of style.layers) {
    if (l.id === "residential" && spec.heights) layers.push(heightsLayer(spec.heights));
    // Hills under the water and roads.
    if (l.id === "waterway" && spec.shade) layers.push(hillshadeLayer(spec.shade, spec.heights ? HEIGHTS_FROM : SHADE_FROM));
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

const stopsOf = (t: MapTheme): Stops => SPECS[t].ramp ?? LIGHT_STOPS;
/** The score colors a theme's roads are drawn in. */
export const themedScoreRamp = (t: MapTheme): ExpressionSpecification =>
  byScore(stopsOf(t));

/** The scored roads in a theme. */
export function themedRoadLayers(base: LayerSpecification[], t: MapTheme): LayerSpecification[] {
  const stops = stopsOf(t);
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
    if (t === "atlas" && l.id === "sl-casing") {
      // The atlas mark for the best roads: a green edge on both sides, under the road. Dots beside it
      // folded over themselves in hairpins and read as a footpath (plan 190).
      out.push({
        id: "sl-scenic", type: "line", source: "roads", minzoom: 7,
        filter: [">=", ["get", "score"], 70],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#3c953c", "line-width": width(5.5, 9, 15.5) },
      } as LayerSpecification);
    }
    if (l.id === "sl-line" || l.id === "sl-far") layer = recolor(l, { "line-color": roadLineColor(stops) });
    if (l.id === "sl-selected") layer = recolor(l, { "line-color": byScore(stops) });
    if (LIGHT.includes(t) && l.id === "sl-casing") layer = recolor(l, { "line-color": byScore(LIGHT_EDGE), "line-opacity": 0.9 });
    // White around the open road disappears on snow and paper.
    if (LIGHT.includes(t) && l.id === "sl-selected-casing") layer = recolor(l, { "line-color": "#1d232b" });
    if (LIGHT.includes(t) && (l.id === "sl-names" || l.id === "sl-end-names")) layer = recolor(l, { "text-color": "#1d232b", "text-halo-color": "#f6f4ee" });
    out.push(layer);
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
    const was = before.get(l.id);
    if (was && (was.minzoom !== l.minzoom || was.maxzoom !== l.maxzoom)) map.setLayerZoomRange(l.id, l.minzoom ?? 0, l.maxzoom ?? 24);
    const old = was?.paint ?? {};
    const now = l.paint ?? {};
    for (const key of new Set([...Object.keys(old), ...Object.keys(now)])) {
      if (JSON.stringify(old[key]) !== JSON.stringify(now[key])) map.setPaintProperty(l.id, key as Parameters<MLMap["setPaintProperty"]>[1], now[key] as Parameters<MLMap["setPaintProperty"]>[2]);
    }
  });
}
