import type { ExpressionSpecification, LayerSpecification, Map as MLMap, StyleSpecification, VectorTileSource } from "maplibre-gl";
import { RAMP } from "./roads";

// Sunday Line map theme: our own style over OpenFreeMap vector tiles
// (OpenStreetMap data in the OpenMapTiles schema). Every color, width, and
// label is ours to change.
export const THEME = {
  ground: "#14171c",
  wood: "#19251f",
  park: "#1b2922",
  wetland: "#17232a",
  water: "#0e2133",
  waterLine: "#1d4563",
  residential: "#1a1d23",
  roadMinor: "#2c3139",
  roadMid: "#434a55",
  roadMajor: "#5a6270",
  roadHighway: "#788090",
  label: "#c3c9d2",
  labelDim: "#868d98",
  halo: "#0c0e11",
  boundary: "#4a4f58",
  parkLine: "#3f6b4f",
  lmNational: "#8fdc9c",
  lmState: "#9fd3ae",
  lmForest: "#79ad88",
  lmWild: "#8aa99a",
  lmPeak: "#ddd6c8",
  lmVolcano: "#f2a468",
  lmPass: "#b9b2a6",
  lmView: "#e7d38b",
  lmWater: "#7fb2dc",
};

/** Our scored roads go just under this layer: above the base map, under every label. */
export const ROADS_BEFORE = "water-names";

/** Layers hidden while the satellite view is on. */
export const VECTOR_BASE_LAYERS = [
  "residential", "wood", "wetland", "park", "natpark", "waterway", "water",
  "road-minor", "road-mid", "road-major", "road-highway",
];

export const scoreRamp: ExpressionSpecification = [
  "interpolate", ["linear"], ["get", "score"],
  ...RAMP.flatMap(([v, c]) => [v, c]),
] as unknown as ExpressionSpecification;

// ---- Street tiles when a blocker blocks OpenFreeMap (11.80) ----
// On 2026-11-24 the EasyPrivacy filter list (on by default in uBlock Origin,
// and used by Brave) started blocking tiles.openfreemap.org/planet, which left
// the street map blank. A blocked request fails at once, so the map checks
// first; if it's blocked, the same tiles come through this site instead
// (/streets, rewritten to OpenFreeMap in next.config.ts).
const OMT = "https://tiles.openfreemap.org/planet";
const STREETS_HERE = "/streets";
let streetsP: Promise<void> | null = null;
let streetsHere = false;

/** Finds out whether OpenFreeMap's tiles are blocked here. */
export function checkStreets(): Promise<void> {
  streetsP ??= Promise.race([
    fetch(OMT).then(() => false, () => true),
    new Promise<boolean>((r) => setTimeout(() => r(false), 4000)),
  ]).then((blocked) => {
    streetsHere = blocked;
  });
  return streetsP;
}

/**
 * Sends a map's street tiles through this site if they turn out to be blocked.
 * The map doesn't wait for the answer (plan 77): it used to, so a slow reply
 * from OpenFreeMap kept the whole map blank for up to 4 seconds.
 */
export function watchStreets(map: MLMap): void {
  if (streetsHere) return; // known before the map was made
  checkStreets().then(() => {
    if (!streetsHere) return;
    const again = () => (map.getSource("omt") as VectorTileSource | undefined)?.setUrl(OMT);
    if (map.getSource("omt")) again();
    else map.once("style.load", again);
  }).catch(() => {}); // the map is gone
}

/** The map's transformRequest: OpenFreeMap tile requests go through this site when blocked. */
export function streetsRequest(url: string): { url: string } {
  return streetsHere && url.startsWith(OMT) ? { url: location.origin + STREETS_HERE + url.slice(OMT.length) } : { url };
}

export function baseStyle(): StyleSpecification {
  const t = THEME;
  const name: ExpressionSpecification = ["coalesce", ["get", "name:en"], ["get", "name"]];
  const road = (id: string, classes: string[], color: string, widths: [number, number, number], minzoom = 5): LayerSpecification => ({
    id, type: "line", source: "omt", "source-layer": "transportation", minzoom,
    filter: ["match", ["get", "class"], classes, true, false],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": color,
      "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 6, widths[0], 12, widths[1], 16, widths[2]],
    },
  });
  const layers: LayerSpecification[] = [
    { id: "ground", type: "background", paint: { "background-color": t.ground } },
    // Satellite (plan 48): Sentinel-2 cloudless far out, so zooming out no longer pops to USGS's dark world
    // photo; USGS aerial photos from zoom 9, faded in over a zoom and given richer color and contrast.
    {
      id: "imagery-far", type: "raster", source: "s2", minzoom: 6.5, maxzoom: 10, layout: { visibility: "none" },
      paint: { "raster-saturation": 0.1, "raster-contrast": 0.08 },
    },
    // The country and regions (plan 90): NASA's Blue Marble. The Sentinel photo is made of strips taken on
    // different days, which show as light and dark stripes from far out. It fades to that one by zoom 7.5.
    {
      id: "imagery-world", type: "raster", source: "blue-marble", maxzoom: 7.5, layout: { visibility: "none" },
      paint: {
        "raster-opacity": ["interpolate", ["linear"], ["zoom"], 6.5, 1, 7.5, 0],
        "raster-saturation": 0.05, "raster-brightness-min": 0.05,
      },
    },
    {
      id: "imagery", type: "raster", source: "usgs", minzoom: 9, layout: { visibility: "none" },
      paint: {
        "raster-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0, 10, 1],
        "raster-saturation": 0.3, "raster-contrast": 0.2, "raster-brightness-min": 0.02, "raster-brightness-max": 0.95,
      },
    },
    { id: "residential", type: "fill", source: "omt", "source-layer": "landuse", filter: ["==", ["get", "class"], "residential"], paint: { "fill-color": t.residential } },
    { id: "wood", type: "fill", source: "omt", "source-layer": "landcover", filter: ["==", ["get", "class"], "wood"], paint: { "fill-color": t.wood } },
    { id: "wetland", type: "fill", source: "omt", "source-layer": "landcover", filter: ["==", ["get", "class"], "wetland"], paint: { "fill-color": t.wetland } },
    { id: "park", type: "fill", source: "omt", "source-layer": "park", paint: { "fill-color": t.park, "fill-opacity": 0.8 } },
    {
      id: "park-outline", type: "line", source: "omt", "source-layer": "park", minzoom: 7,
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "line-color": t.parkLine, "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.5, 13, 1.5], "line-opacity": 0.7 },
    },
    // National parks stand out from the other green (plan 171), from far out, under the water and roads.
    { id: "natpark", type: "fill", source: "omt", "source-layer": "park", filter: ["all", ["==", ["geometry-type"], "Polygon"], isNationalPark(name)], paint: { "fill-color": t.lmNational, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0.2, 12, 0.1] } },
    {
      id: "natpark-line", type: "line", source: "omt", "source-layer": "park", minzoom: 5,
      filter: ["all", ["==", ["geometry-type"], "Polygon"], isNationalPark(name)],
      paint: { "line-color": t.lmNational, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.8, 9, 1.6, 13, 2.4], "line-opacity": 0.8 },
    },
    { id: "waterway", type: "line", source: "omt", "source-layer": "waterway", paint: { "line-color": t.waterLine, "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.5, 14, 2] } },
    { id: "water", type: "fill", source: "omt", "source-layer": "water", paint: { "fill-color": t.water } },
    { id: "boundary", type: "line", source: "omt", "source-layer": "boundary", filter: ["<=", ["coalesce", ["get", "admin_level"], 99], 4], paint: { "line-color": t.boundary, "line-dasharray": [3, 2], "line-width": 1 } },
    road("road-minor", ["minor", "service", "track"], t.roadMinor, [0.3, 1, 5], 11),
    road("road-mid", ["secondary", "tertiary"], t.roadMid, [0.5, 1.5, 7]),
    road("road-major", ["primary", "trunk"], t.roadMajor, [0.7, 2, 9]),
    road("road-highway", ["motorway"], t.roadHighway, [0.9, 2.5, 10]),
    {
      id: "road-names", type: "symbol", source: "omt", "source-layer": "transportation_name", minzoom: 12,
      layout: { "symbol-placement": "line", "text-field": name, "text-font": ["Noto Sans Regular"], "text-size": 11 },
      paint: { "text-color": t.labelDim, "text-halo-color": t.halo, "text-halo-width": 1.5 },
    },
    ...landmarkLayers(name),
    {
      id: "places", type: "symbol", source: "omt", "source-layer": "place",
      filter: ["match", ["get", "class"], ["city", "town", "village", "hamlet"], true, false],
      layout: {
        "text-field": name, "text-font": ["Noto Sans Bold"],
        "text-size": ["match", ["get", "class"], "city", 15, "town", 13, 11],
      },
      paint: { "text-color": t.label, "text-halo-color": t.halo, "text-halo-width": 2 },
    },
  ];
  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      omt: {
        type: "vector", url: "https://tiles.openfreemap.org/planet",
        attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">&copy; OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">&copy; OpenStreetMap contributors</a>',
      },
      usgs: {
        type: "raster", tileSize: 256, maxzoom: 16,
        tiles: ["https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"],
        attribution: "Imagery: USGS The National Map",
      },
      "blue-marble": {
        type: "raster", tileSize: 256, maxzoom: 8,
        tiles: ["https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg"],
        attribution: "Blue Marble: NASA",
      },
      s2: {
        type: "raster", tileSize: 256, maxzoom: 13,
        tiles: ["https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg"],
        attribution: '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless by EOX IT Services GmbH</a> (Contains modified Copernicus Sentinel data 2016)',
      },
    },
    layers,
  };
}

// ---- Landmarks (11.34): parks, peaks, volcanoes, passes, viewpoints, lakes ----
// All from the same OpenFreeMap tiles (OpenStreetMap data); peaks are in the
// tiles from zoom 7, parks from zoom 4. Park types in the
// tiles are inconsistent (some state parks are tagged national_park), so parks
// are sorted by name.

const has = (word: string, n: ExpressionSpecification): ExpressionSpecification => ["in", word, n] as ExpressionSpecification;
const anyOf = (words: string[], n: ExpressionSpecification): ExpressionSpecification =>
  ["any", ...words.map((w) => has(w, n))] as ExpressionSpecification;

const STATE = ["State Park", "State Recreation Area", "State Natural Area", "State Scenic", "State Beach", "State Historic", "State Forest", "State Seashore"];
const NATIONAL = ["National Park", "National Monument", "National Seashore", "National Lakeshore", "National Recreation Area",
  "National Preserve", "National Scenic Area", "National Historical Park", "Parkway"];
const FOREST = ["National Forest", "National Grassland"];
const WILD = ["Wilderness", "Wildlife Refuge"];

/** One of the National Parks themselves (plan 171), not a parkway, a monument or a state park. Redwood is "National and State Parks". */
function isNationalPark(n: ExpressionSpecification): ExpressionSpecification {
  return ["any",
    has("National and State Park", n),
    ["all", has("National Park", n), ["!", has("Parkway", n)], ["!", anyOf(STATE, n)]],
  ] as unknown as ExpressionSpecification;
}

/** "Zion", with "National Park" small under it. */
function parkName(n: ExpressionSpecification): ExpressionSpecification {
  const at = ["index-of", " National", n];
  return ["case", [">", at, 0], ["format", ["slice", n, 0, at], {}, "\n", {}, ["slice", n, ["+", at, 1]], { "font-scale": 0.75 }], ["format", n, {}]] as unknown as ExpressionSpecification;
}

/** natpark | state | forest | national | wild | "" (not labeled). State before the rest: some state parks are tagged national_park. */
function parkKind(n: ExpressionSpecification): ExpressionSpecification {
  return ["case",
    isNationalPark(n), "natpark",
    anyOf(STATE, n), "state",
    anyOf(FOREST, n), "forest",
    anyOf(NATIONAL, n), "national",
    anyOf(WILD, n), "wild",
    "",
  ] as unknown as ExpressionSpecification;
}

/** Icon ids drawn by landmarkIcon(); MapView adds them when the map asks. */
export const LANDMARK_ICONS = ["lm-natpark", "lm-national", "lm-state", "lm-forest", "lm-wild", "lm-peak", "lm-volcano", "lm-pass", "lm-view"] as const;

function landmarkLayers(name: ExpressionSpecification): LayerSpecification[] {
  const t = THEME;
  const halo = { "text-halo-color": t.halo, "text-halo-width": 1.6 };
  const label = (size: number, font = "Noto Sans Regular") => ({
    "text-field": name, "text-font": [font], "text-size": size,
    "text-max-width": 8, "text-optional": true,
    // Labels may sit on any side of their icon, so a park name and the peak inside it both fit.
    "text-variable-anchor": ["top", "bottom", "right", "left"], "text-radial-offset": 0.9,
  });
  const park = (kind: string, minzoom: number, color: string, size: number): LayerSpecification => ({
    id: `park-${kind}`, type: "symbol", source: "omt", "source-layer": "park", minzoom,
    filter: ["all", ["==", ["geometry-type"], "Point"], ["has", "name"], ["==", parkKind(name), kind]],
    // A lone tree icon says little: a park's name must show, its icon may drop out when crowded.
    layout: { ...label(size, kind === "national" ? "Noto Sans Bold" : "Noto Sans Regular"), "text-optional": false, "icon-optional": true, "icon-image": `lm-${kind}`, "symbol-sort-key": ["coalesce", ["get", "rank"], 9] },
    paint: { "text-color": color, ...halo },
  }) as unknown as LayerSpecification;
  // A height of exactly 0 in the map data means nobody filled it in (Old Field Gap, near the Dragon).
  const elevation = ["case", ["!=", ["coalesce", ["get", "ele_ft"], 0], 0], ["concat", ["number-format", ["get", "ele_ft"], { locale: "en-US" }], " ft"], ""];
  const withEle = ["format", name, {}, "\n", {}, elevation, { "font-scale": 0.85 }];
  // Smaller and fainter than the parks (plan 171).
  const peak = (id: string, cls: string, icon: string, minzoom: number, color: string, extra: unknown[] = [], maxzoom = 24): LayerSpecification => ({
    id, type: "symbol", source: "omt", "source-layer": "mountain_peak", minzoom, maxzoom,
    filter: ["all", ["==", ["get", "class"], cls], ...extra],
    layout: { ...label(cls === "volcano" ? 11 : 10), "text-field": withEle, "icon-image": icon, "icon-size": 0.75,
      "symbol-sort-key": ["-", 0, ["coalesce", ["get", "ele"], 0]] },
    paint: { "text-color": color, ...halo, "text-opacity": 0.75, "icon-opacity": 0.75 },
  }) as unknown as LayerSpecification;
  return [
    {
      id: "water-names", type: "symbol", source: "omt", "source-layer": "water_name", minzoom: 8,
      filter: ["match", ["get", "class"], ["lake", "reservoir", "bay"], true, false],
      layout: { "text-field": name, "text-font": ["Noto Sans Italic"], "text-size": 11, "text-max-width": 8 },
      paint: { "text-color": t.lmWater, ...halo },
    },
    park("wild", 11, t.lmWild, 11),
    park("forest", 10, t.lmForest, 11),
    park("state", 10, t.lmState, 11),
    {
      id: "viewpoints", type: "symbol", source: "omt", "source-layer": "poi", minzoom: 12,
      filter: ["==", ["get", "subclass"], "viewpoint"],
      layout: { ...label(11), "icon-image": "lm-view" },
      paint: { "text-color": t.lmView, ...halo },
    } as unknown as LayerSpecification,
    peak("passes", "saddle", "lm-pass", 11, t.lmPass),
    peak("peaks-all", "peak", "lm-peak", 13, t.lmPeak),
    peak("peaks-major", "peak", "lm-peak", 10.5, t.lmPeak, [["<=", ["coalesce", ["get", "rank"], 9], 1]], 13),
    // Last layers win when labels collide: volcanoes over peaks, monuments and parkways over those, the National Parks over all.
    peak("volcanoes", "volcano", "lm-volcano", 9, t.lmVolcano),
    park("national", 9, t.lmNational, 12),
    {
      id: "park-natpark", type: "symbol", source: "omt", "source-layer": "park", minzoom: 5.5,
      filter: ["all", ["==", ["geometry-type"], "Point"], isNationalPark(name)],
      layout: {
        ...label(13, "Noto Sans Bold"), "text-field": parkName(name), "text-size": ["interpolate", ["linear"], ["zoom"], 5.5, 11, 8, 13, 11, 15],
        "text-optional": false, "icon-optional": true, "icon-image": "lm-natpark", "icon-size": ["interpolate", ["linear"], ["zoom"], 5.5, 0.8, 9, 1.1],
        "text-radial-offset": 1.1, "symbol-sort-key": ["coalesce", ["get", "rank"], 9],
      },
      paint: { "text-color": t.lmNational, ...halo, "text-halo-width": 2 },
    } as unknown as LayerSpecification,
  ];
}

/** Draws a landmark icon at 2x for sharp phones. Null for ids that aren't ours. */
export function landmarkIcon(id: string): ImageData | null {
  if (!(LANDMARK_ICONS as readonly string[]).includes(id) || typeof document === "undefined") return null;
  const S = 28;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  if (!g) return null;
  const t = THEME;
  const outline = () => { g.lineWidth = 2; g.strokeStyle = t.halo; g.stroke(); };
  const tri = (color: string, flat = false) => {
    g.beginPath();
    if (flat) { g.moveTo(3, 25); g.lineTo(11, 9); g.lineTo(17, 9); g.lineTo(25, 25); }
    else { g.moveTo(3, 25); g.lineTo(14, 4); g.lineTo(25, 25); }
    g.closePath();
    g.fillStyle = color; g.fill(); outline();
  };
  const tree = (bg: string) => {
    g.beginPath(); g.arc(14, 14, 12, 0, Math.PI * 2); g.fillStyle = bg; g.fill(); outline();
    g.beginPath(); g.moveTo(14, 5); g.lineTo(21, 18); g.lineTo(7, 18); g.closePath(); g.fillStyle = t.halo; g.fill();
    g.fillRect(12.5, 18, 3, 4);
  };
  switch (id) {
    case "lm-natpark": case "lm-national": tree(t.lmNational); break;
    case "lm-state": tree(t.lmState); break;
    case "lm-forest": tree(t.lmForest); break;
    case "lm-wild": tree(t.lmWild); break;
    case "lm-peak": tri(t.lmPeak); break;
    case "lm-volcano":
      tri(t.lmVolcano, true);
      g.beginPath(); g.arc(12, 5, 2.5, 0, Math.PI * 2); g.arc(16.5, 3.5, 2.5, 0, Math.PI * 2); g.fillStyle = t.lmPeak; g.fill();
      break;
    case "lm-pass":
      g.beginPath(); g.moveTo(3, 23); g.lineTo(9, 8); g.lineTo(14, 16); g.lineTo(19, 8); g.lineTo(25, 23); g.closePath();
      g.fillStyle = t.lmPass; g.fill(); outline();
      break;
    case "lm-view":
      g.beginPath(); g.ellipse(14, 14, 12, 8, 0, 0, Math.PI * 2); g.fillStyle = t.lmView; g.fill(); outline();
      g.beginPath(); g.arc(14, 14, 4, 0, Math.PI * 2); g.fillStyle = t.halo; g.fill();
      break;
  }
  return g.getImageData(0, 0, S, S);
}

/**
 * A road's line color: the score ramp, with weaker roads fading back when
 * zoomed out (score 40 at 45% to 70 at full, at zoom 6; everything full by 11),
 * so the better roads stand out. The fading is in the color's alpha, not the
 * layer's line-opacity (plan 41): that stays a plain number the map can fade
 * on the GPU when roads first appear, without reprocessing every road.
 */
export function roadLineColor(ramp: [number, string][]): ExpressionSpecification {
  const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const at = (v: number): number[] => {
    if (v <= ramp[0][0]) return rgb(ramp[0][1]);
    for (let i = 1; i < ramp.length; i++) {
      const [v1, c1] = ramp[i];
      if (v <= v1) {
        const [v0, c0] = ramp[i - 1];
        const t = (v - v0) / (v1 - v0);
        const a = rgb(c0), b = rgb(c1);
        return a.map((x, k) => Math.round(x + (b[k] - x) * t));
      }
    }
    return rgb(ramp[ramp.length - 1][1]);
  };
  const alpha = (v: number) => (v <= 40 ? 0.45 : v >= 70 ? 1 : 0.45 + ((v - 40) / 30) * 0.55);
  const stops = [...new Set([...ramp.map(([v]) => v), 40, 70])].sort((a, b) => a - b);
  const dim = ["interpolate", ["linear"], ["get", "score"],
    ...stops.flatMap((v) => [v, `rgba(${at(v).join(", ")}, ${+alpha(v).toFixed(3)})`])];
  const full = ["interpolate", ["linear"], ["get", "score"], ...ramp.flatMap(([v, c]) => [v, c])];
  return ["interpolate", ["linear"], ["zoom"], 6, dim, 11, full] as unknown as ExpressionSpecification;
}

/** Our scored roads, drawn above the base map and below the place labels. */
export function roadLayers(): LayerSpecification[] {
  const width = (a: number, b: number, c: number): ExpressionSpecification =>
    ["interpolate", ["linear"], ["zoom"], 6, a, 10, b, 15, c];
  return [
    {
      // Phones (11.41): a soft glow under the road a card is showing, so it
      // stands out even when it runs behind the cards or the search box. The
      // road keeps its own color on top. Only on phones.
      id: "sl-hover-glow", type: "line", source: "roads-hover", filter: ["==", ["get", "glow"], true],
      layout: { "line-cap": "round", "line-join": "round" },
      // Narrow and soft: a wide blurred line folds over itself on tight curves.
      paint: { "line-color": "#fff1cc", "line-width": width(9, 12, 17), "line-blur": width(6, 8, 11), "line-opacity": 0.45 },
    },
    {
      // Every road (plan 86, lib/farRoads.ts), under the ones with details and in
      // the same colors, so roads brighten as the map zooms in instead of popping in.
      id: "sl-far", type: "line", source: "sl-far", "source-layer": "roads", maxzoom: 10.5,
      layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "score"] },
      paint: {
        "line-color": roadLineColor(RAMP),
        "line-width": [
          "interpolate", ["linear"], ["zoom"],
          2, ["interpolate", ["linear"], ["get", "score"], 40, 0.4, 75, 0.9],
          6, ["interpolate", ["linear"], ["get", "score"], 40, 1, 75, 2.6],
          10, ["interpolate", ["linear"], ["get", "score"], 40, 2, 75, 4.5],
        ],
        "line-opacity": 1,
      },
    },
    {
      id: "sl-casing", type: "line", source: "roads",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#08090b",
        "line-width": [
          "interpolate", ["linear"], ["zoom"],
          6, ["interpolate", ["linear"], ["get", "score"], 40, 2, 75, 5.5],
          10, ["interpolate", ["linear"], ["get", "score"], 40, 3.5, 75, 7],
          15, 10,
        ],
        "line-opacity": 0.85,
      },
    },
    {
      id: "sl-line", type: "line", source: "roads",
      layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "score"] },
      paint: {
        "line-color": roadLineColor(RAMP),
        // Better roads draw wider and brighter when zoomed out, so they stand out.
        "line-width": [
          "interpolate", ["linear"], ["zoom"],
          6, ["interpolate", ["linear"], ["get", "score"], 40, 1, 75, 3.5],
          10, ["interpolate", ["linear"], ["get", "score"], 40, 2, 75, 4.5],
          15, 7,
        ],
        "line-opacity": 1,
      },
    },
    // The road under the mouse or the card, and the open one, each its own one-road
    // source: changing a filter on "roads" rebuilds every road in view, which lags
    // the cursor when thousands are in view.
    {
      id: "sl-hover", type: "line", source: "roads-hover",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": width(4, 6, 12), "line-opacity": 0.55 },
    },
    {
      id: "sl-selected-casing", type: "line", source: "roads-picked",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": width(5, 8, 14) },
    },
    {
      id: "sl-selected", type: "line", source: "roads-picked",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": scoreRamp, "line-width": width(2.5, 4.5, 9) },
    },
    {
      id: "sl-names", type: "symbol", source: "roads", minzoom: 10.5,
      layout: {
        "symbol-placement": "line", "text-field": ["get", "name"], "text-font": ["Noto Sans Bold"],
        "text-size": 12, "symbol-spacing": 400,
        // Where names would overlap, the better road keeps its name.
        "symbol-sort-key": ["-", 0, ["get", "score"]],
      },
      paint: { "text-color": "#f3f4f6", "text-halo-color": "#0c0e11", "text-halo-width": 2 },
    },
    // Where the open road starts and stops (plan 120), in words only (plan 125).
    {
      id: "sl-end-names", type: "symbol", source: "roads-picked", minzoom: 9, filter: ["has", "end"],
      layout: {
        "text-field": ["get", "end"], "text-font": ["Noto Sans Bold"], "text-size": 13,
        // Above the end, or under it at the south end, where the road goes up from it.
        "text-anchor": ["match", ["get", "end"], "South end", "top", "bottom"],
        "text-offset": ["match", ["get", "end"], "South end", ["literal", [0, 0.6]], ["literal", [0, -0.6]]],
      },
      paint: { "text-color": "#f3f4f6", "text-halo-color": "#0c0e11", "text-halo-width": 2 },
    },
  ];
}
