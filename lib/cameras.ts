import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";
import { CELLS_BASE, keysIn } from "./roadData";

/**
 * License plate cameras (plan 53): the cameras DeFlock volunteers map in
 * OpenStreetMap, as a layer you turn on in Map look. A weekly job in the
 * sunday-line-data repo writes cameras.json; nothing loads until the layer is on.
 * Each camera is a dot, with a wedge for each way it faces once you're close.
 */

export const CAMERAS_URL = process.env.NEXT_PUBLIC_CAMERAS_URL || `${CELLS_BASE}/cameras.json`;
/** The same cameras in one small file per square, for counting them along a road (plan 73). */
const SQUARES_BASE = CAMERAS_URL.replace(/cameras\.json$/, "cams");
/** The dots draw from this zoom on. */
export const CAMERA_ZOOM = 8;
/** A camera this close to the road's line, in meters, is counted as on it: they stand at the roadside. */
const ALONG_M = 30;
const KEY = "sl-cameras";
const SOURCE = "cameras";
const CREDIT = 'Cameras: <a href="https://deflock.org" target="_blank" rel="noopener">DeFlock</a>, OpenStreetMap contributors';
export const CAMERA_LAYERS = ["cam-cone", "cam-dot"] as const;

export function savedCameras(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function saveCameras(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the layer lasts until the page closes.
  }
}

const TOLD = "sl-camera-tip";
/** Whether to say the cameras need a closer look: the first time only, on this device (plan 100). */
export function tellToZoomOnce(): boolean {
  try {
    if (localStorage.getItem(TOLD) === "1") return false;
    localStorage.setItem(TOLD, "1");
  } catch {
    // Storage blocked: say it.
  }
  return true;
}

type Point = [number, number, ...number[]];
type Collection = { type: "FeatureCollection"; features: GeoJSON.Feature<GeoJSON.Point, { d?: number }>[] };

/** A dot for every camera and a wedge for each way it faces. */
export function cameraFeatures(points: Point[]): Collection {
  const features: Collection["features"] = [];
  for (const [lon, lat, ...dirs] of points) {
    const geometry: GeoJSON.Point = { type: "Point", coordinates: [lon, lat] };
    features.push({ type: "Feature", properties: {}, geometry });
    for (const d of dirs) features.push({ type: "Feature", properties: { d }, geometry });
  }
  return { type: "FeatureCollection", features };
}

let loading: Promise<Collection> | null = null;
function loadCameras(): Promise<Collection> {
  loading ??= fetch(CAMERAS_URL)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`cameras ${r.status}`))))
    .then((doc: { cameras: Point[] }) => cameraFeatures(doc.cameras))
    .catch((e) => {
      loading = null; // try again next time it's turned on
      throw e;
    });
  return loading;
}

/** The cameras standing along a line: each one within ALONG_M of it. */
export function alongLine(points: Point[], line: [number, number][]): [number, number][] {
  if (line.length < 2) return [];
  const M = 111_320;
  const kx = Math.cos((line[Math.floor(line.length / 2)][1] * Math.PI) / 180) * M;
  const near = (p: Point) => {
    for (let i = 1; i < line.length; i++) {
      const ax = (line[i - 1][0] - p[0]) * kx, ay = (line[i - 1][1] - p[1]) * M;
      const dx = (line[i][0] - line[i - 1][0]) * kx, dy = (line[i][1] - line[i - 1][1]) * M;
      const len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
      if (Math.hypot(ax + t * dx, ay + t * dy) <= ALONG_M) return true;
    }
    return false;
  };
  const [w, s, e, n] = boxOf(line);
  return points.filter((p) => p[0] >= w && p[0] <= e && p[1] >= s && p[1] <= n && near(p)).map((p) => [p[0], p[1]]);
}

/** A line's box, with room for the cameras beside it. */
function boxOf(line: [number, number][]): [number, number, number, number] {
  let [w, s, e, n] = [180, 90, -180, -90];
  for (const [x, y] of line) {
    w = Math.min(w, x); e = Math.max(e, x);
    s = Math.min(s, y); n = Math.max(n, y);
  }
  return [w - 0.001, s - 0.001, e + 0.001, n + 0.001];
}

const get = <T>(url: string): Promise<T> =>
  fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error(`${url} ${r.status}`))));

let squares: Promise<{ squares: Record<string, number> }> | null = null;

/** The cameras mapped along each of these roads. Loads only the squares they run through, once each; throws if one doesn't load. */
export async function camerasAlongEach(lines: [number, number][][]): Promise<[number, number][][]> {
  if (!lines.some((l) => l.length > 1)) return lines.map(() => []);
  squares ??= get<{ squares: Record<string, number> }>(`${SQUARES_BASE}/index.json`).catch((e) => {
    squares = null;
    throw e;
  });
  const index = (await squares).squares;
  const keys = [...new Set(lines.flatMap((l) => (l.length > 1 ? keysIn(boxOf(l), 1) : [])))].filter((k) => index[k]);
  const lists = await Promise.all(keys.map((k) => get<{ cameras: Point[] }>(`${SQUARES_BASE}/${k}.json`)));
  const cameras = lists.flatMap((l) => l.cameras);
  return lines.map((l) => alongLine(cameras, l));
}

/** The cameras mapped along one road. */
export const camerasAlong = async (line: [number, number][]) => (await camerasAlongEach([line]))[0];

/** The wedge: points up (north) from its center, fading out, so it can turn to face any way. */
function coneImage(): ImageData {
  const size = 96;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const r = size / 2;
  const half = (28 * Math.PI) / 180;
  const fill = g.createRadialGradient(r, r, 2, r, r, r);
  fill.addColorStop(0, "rgba(34, 211, 238, 0.85)");
  fill.addColorStop(1, "rgba(34, 211, 238, 0.12)");
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(r, r);
  g.arc(r, r, r, -Math.PI / 2 - half, -Math.PI / 2 + half);
  g.closePath();
  g.fill();
  return g.getImageData(0, 0, size, size);
}

/** The (empty) source and its two layers, above the roads and below heads-ups. */
export function addCameraLayers(map: MLMap, before?: string) {
  if (map.getSource(SOURCE)) return;
  map.addSource(SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
    attribution: CREDIT,
  });
  if (!map.hasImage("cam-cone")) map.addImage("cam-cone", coneImage(), { pixelRatio: 2 });
  map.addLayer({
    id: "cam-cone", type: "symbol", source: SOURCE, minzoom: 12,
    filter: ["has", "d"],
    layout: {
      visibility: "none",
      "icon-image": "cam-cone", "icon-rotate": ["get", "d"], "icon-rotation-alignment": "map",
      "icon-allow-overlap": true, "icon-ignore-placement": true,
      "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.9, 16, 1.8],
    },
  }, before);
  map.addLayer({
    id: "cam-dot", type: "circle", source: SOURCE, minzoom: CAMERA_ZOOM,
    filter: ["!", ["has", "d"]],
    layout: { visibility: "none" },
    paint: {
      "circle-color": "#22d3ee",
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 2, 12, 3.5, 16, 5],
      "circle-stroke-color": "#0b1418",
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 8, 0.5, 13, 1.5],
    },
  }, before);
}

const ROUTE = "route-cameras";
/** The cameras along the open route (plan 101), drawn at any zoom: a day's drive is often wider than the layer's. */
export function showRouteCameras(map: MLMap, points: [number, number][] | null, before?: string) {
  if (!map.getSource(ROUTE)) {
    if (!points?.length) return;
    map.addSource(ROUTE, { type: "geojson", data: cameraFeatures([]), attribution: CREDIT });
    map.addLayer({
      id: ROUTE, type: "circle", source: ROUTE,
      paint: {
        "circle-color": "#22d3ee",
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 3.5, 12, 6],
        "circle-stroke-color": "#0b1418",
        "circle-stroke-width": 2,
      },
    }, before);
  }
  (map.getSource(ROUTE) as GeoJSONSource).setData(cameraFeatures(points ?? []));
  // Hidden when empty, so the credit shows only with them.
  map.setLayoutProperty(ROUTE, "visibility", points?.length ? "visible" : "none");
}

/** Turn the layer on or off, loading the cameras the first time it's on. */
export function showCameras(map: MLMap, on: boolean) {
  for (const id of CAMERA_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  if (!on) return;
  loadCameras()
    .then((data) => (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(data))
    .catch(() => {
      // Offline or not published yet: the layer stays empty.
    });
}

/** DeFlock's own map, opened on the area in view. */
export function deflockLink(b: [number, number, number, number] | null): string {
  if (!b) return "https://maps.deflock.org";
  const [w, s, e, n] = b;
  const lat = (s + n) / 2;
  const lng = (w + e) / 2;
  const zoom = Math.max(3, Math.min(16, Math.log2((360 * 3) / Math.max(e - w, 0.01))));
  return `https://maps.deflock.org/?lat=${lat.toFixed(4)}&lng=${lng.toFixed(4)}&zoom=${zoom.toFixed(1)}`;
}
