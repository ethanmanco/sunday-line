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
/** And the wedges from this one, where a camera also starts answering taps (plan 147): the wedge is the sign that it does. */
export const WEDGE_ZOOM = 12;
/** A camera this close to the road's line, in meters, is counted as on it: they stand at the roadside. */
const ALONG_M = 30;
const KEY = "sl-cameras";
const DOTS = "cameras";
const WEDGES = "camera-wedges";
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

export type Point = [number, number, ...number[]];
type Collection = { type: "FeatureCollection"; features: GeoJSON.Feature<GeoJSON.Point, { d?: number; x?: number; y?: number; ring?: number }>[] };

/** A dot for every camera, or a wedge for each way it faces. */
export function cameraFeatures(points: Point[], wedges = false): Collection {
  const features: Collection["features"] = [];
  for (const [lon, lat, ...dirs] of points) {
    const geometry: GeoJSON.Point = { type: "Point", coordinates: [lon, lat] };
    // Its exact place, so a tap can look it up: the map rounds the drawn one (plan 131).
    if (!wedges) features.push({ type: "Feature", properties: { x: lon, y: lat }, geometry });
    else for (const d of dirs) features.push({ type: "Feature", properties: { d }, geometry });
  }
  return { type: "FeatureCollection", features };
}

let loading: Promise<Point[]> | null = null;
function loadCameras(): Promise<Point[]> {
  loading ??= fetch(CAMERAS_URL)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`cameras ${r.status}`))))
    .then((doc: { cameras: Point[] }) => doc.cameras)
    .catch((e) => {
      loading = null; // try again next time it's turned on
      throw e;
    });
  return loading;
}

/** Start on the file with the page, if the layer was left on: it's there by the time the map is. */
export function preloadCameras() {
  if (savedCameras()) loadCameras().catch(() => {});
}

/** The cameras standing along a line: each one within ALONG_M of it. */
export function alongLine(points: Point[], line: [number, number][]): [number, number][] {
  if (line.length < 2) return [];
  const M = 111_320;
  const kx = Math.cos((line[Math.floor(line.length / 2)][1] * Math.PI) / 180) * M;
  // In pieces, each with its box: a day's whole way has thousands of points and a city has thousands of cameras.
  const pieces: { from: number; to: number; box: [number, number, number, number] }[] = [];
  for (let from = 1; from < line.length; from += 40) {
    const to = Math.min(line.length, from + 40);
    pieces.push({ from, to, box: boxOf(line.slice(from - 1, to)) });
  }
  const near = (p: Point) => pieces.some(({ from, to, box }) => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3] && onPiece(p, from, to));
  const onPiece = (p: Point, from: number, to: number) => {
    for (let i = from; i < to; i++) {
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

/** Every camera in the squares these boxes touch. Loads only those, once each; throws if one doesn't load. */
async function camerasInSquares(boxes: [number, number, number, number][]): Promise<Point[]> {
  squares ??= get<{ squares: Record<string, number> }>(`${SQUARES_BASE}/index.json`).catch((e) => {
    squares = null;
    throw e;
  });
  const index = (await squares).squares;
  const keys = [...new Set(boxes.flatMap((b) => keysIn(b, 1)))].filter((k) => index[k]);
  const lists = await Promise.all(keys.map((k) => get<{ cameras: Point[] }>(`${SQUARES_BASE}/${k}.json`)));
  return lists.flatMap((l) => l.cameras);
}

/** The cameras in a line's box and `more` degrees around it. */
export async function camerasNear(line: [number, number][], more = 0): Promise<Point[]> {
  if (line.length < 2) return [];
  const [w, s, e, n] = boxOf(line);
  const box: [number, number, number, number] = [w - more, s - more, e + more, n + more];
  return (await camerasInSquares([box])).filter((p) => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3]);
}

/** The cameras mapped along each of these roads. */
export async function camerasAlongEach(lines: [number, number][][]): Promise<[number, number][][]> {
  if (!lines.some((l) => l.length > 1)) return lines.map(() => []);
  const cameras = await camerasInSquares(lines.filter((l) => l.length > 1).map(boxOf));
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

/** The two (empty) sources and their layers, above the roads and below heads-ups. */
export function addCameraLayers(map: MLMap, before?: string) {
  if (map.getSource(DOTS)) return;
  map.addSource(DOTS, { type: "geojson", data: cameraFeatures([]), attribution: CREDIT });
  map.addSource(WEDGES, { type: "geojson", data: cameraFeatures([]) });
  if (!map.hasImage("cam-cone")) map.addImage("cam-cone", coneImage(), { pixelRatio: 2 });
  map.addLayer({
    id: "cam-cone", type: "symbol", source: WEDGES, minzoom: WEDGE_ZOOM,
    layout: {
      visibility: "none",
      "icon-image": "cam-cone", "icon-rotate": ["get", "d"], "icon-rotation-alignment": "map",
      "icon-allow-overlap": true, "icon-ignore-placement": true,
      "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.9, 16, 1.8],
    },
  }, before);
  map.addLayer({
    id: "cam-dot", type: "circle", source: DOTS, minzoom: CAMERA_ZOOM,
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
/** What an open route shows about its cameras: the ones on its roads, the ones on the way between them, and that way (plan 136). */
export interface CamerasOnRoute {
  on: [number, number][];
  between: [number, number][];
  way: [number, number][] | null;
}
/** The cameras along the open route (plan 101), drawn at any zoom: a day's drive is often wider than the layer's. A filled dot is on one of its roads, a ring is on the way between them. */
export function showRouteCameras(map: MLMap, route: CamerasOnRoute | null, before?: string) {
  const points = route && [...route.on, ...route.between];
  if (!map.getSource(ROUTE)) {
    if (!points?.length) return;
    map.addSource(ROUTE, { type: "geojson", data: cameraFeatures([]), attribution: CREDIT });
    map.addLayer({
      id: ROUTE, type: "circle", source: ROUTE,
      paint: {
        "circle-color": ["case", ["has", "ring"], "#0b1418", "#22d3ee"],
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 3.5, 12, 6],
        "circle-stroke-color": ["case", ["has", "ring"], "#22d3ee", "#0b1418"],
        "circle-stroke-width": 2,
      },
    }, before);
  }
  const data = cameraFeatures(points ?? []);
  data.features.slice(route?.on.length ?? 0).forEach((f) => { f.properties.ring = 1; });
  (map.getSource(ROUTE) as GeoJSONSource).setData(data);
  // Hidden when empty, so the credit shows only with them.
  map.setLayoutProperty(ROUTE, "visibility", points?.length ? "visible" : "none");
}

const PICKED = "camera-picked";
const PICKED_VIEW = "camera-picked-view";
/** What a camera may see, drawn from its middle upward and fading with distance: how far each one reads isn't mapped. */
function viewImage(): ImageData {
  const size = 512, r = size / 2, half = (30 * Math.PI) / 180;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const fill = g.createRadialGradient(r, r, 0, r, r, r);
  fill.addColorStop(0, "rgba(34, 211, 238, 0.8)");
  fill.addColorStop(0.45, "rgba(34, 211, 238, 0.42)");
  fill.addColorStop(1, "rgba(34, 211, 238, 0)");
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(r, r);
  g.arc(r, r, r, -Math.PI / 2 - half, -Math.PI / 2 + half);
  g.closePath();
  g.fill();
  return g.getImageData(0, 0, size, size);
}
/** The camera whose card is open, bigger and lit, with what it may see (plan 138): one place can have several. */
export function showPicked(map: MLMap, cameras: Point[] | null, before?: string) {
  if (!map.getSource(PICKED)) {
    if (!cameras) return;
    map.addImage(PICKED_VIEW, viewImage(), { pixelRatio: 2 });
    map.addSource(PICKED, { type: "geojson", data: cameraFeatures([]) });
    map.addSource(PICKED_VIEW, { type: "geojson", data: cameraFeatures([]) });
    map.addLayer({
      id: PICKED_VIEW, type: "symbol", source: PICKED_VIEW,
      layout: {
        "icon-image": PICKED_VIEW, "icon-rotate": ["get", "d"], "icon-rotation-alignment": "map",
        "icon-allow-overlap": true, "icon-ignore-placement": true,
        // About 60 meters on the ground once close in, and never too small to see.
        "icon-size": ["interpolate", ["exponential", 2], ["zoom"], 12, 0.35, 15, 0.6, 17, 1, 19, 3.6],
      },
    }, before);
    map.addLayer({
      id: PICKED, type: "circle", source: PICKED,
      paint: { "circle-color": "#22d3ee", "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 6.5, 16, 8.5], "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 },
    }, before);
  }
  (map.getSource(PICKED) as GeoJSONSource).setData(cameraFeatures(cameras ?? []));
  (map.getSource(PICKED_VIEW) as GeoJSONSource).setData(cameraFeatures(cameras ?? [], true));
}

type Box = [number, number, number, number];

/**
 * The area to draw a layer's cameras for: what the map shows at `farthest`, the
 * layer's farthest zoom, and a little more, so zooming out that far finds them there.
 */
export function cameraBox(lng: number, lat: number, farthest: number, width: number, height: number): Box {
  const across = (width / 512) * (360 / 2 ** farthest) * 1.3;
  const tall = (height / 512) * (360 / 2 ** farthest) * 1.3 * Math.cos((lat * Math.PI) / 180);
  return [lng - across / 2, lat - tall / 2, lng + across / 2, lat + tall / 2];
}

/** The area each source has cameras for now, per map; none while the layer is off. */
const drawnFor = new WeakMap<MLMap, Map<string, Box>>();
/** Maps whose cameras are still on their way. */
const coming = new WeakSet<MLMap>();
/** Whether the first look should wait: the layer is on and its cameras aren't on the map yet. */
export const camerasComing = (map: MLMap) => coming.has(map);

/**
 * Give the map the cameras around the view (plan 123). It used to get all of
 * them: 149,000 cameras and 165,000 wedges, which stopped the page for a
 * quarter second as you started to zoom, and kept map squares waiting after.
 */
function drawNear(map: MLMap, points: Point[], boxes: Map<string, Box>) {
  const b = map.getBounds();
  const c = map.getCenter();
  const el = map.getContainer();
  for (const [id, from] of [[DOTS, CAMERA_ZOOM], [WEDGES, WEDGE_ZOOM]] as const) {
    const source = map.getSource(id) as GeoJSONSource | undefined;
    // Too far out to draw any: what's there can stay for the way back in.
    if (!source || map.getZoom() < from) continue;
    const had = boxes.get(id);
    if (had && b.getWest() >= had[0] && b.getSouth() >= had[1] && b.getEast() <= had[2] && b.getNorth() <= had[3]) continue;
    const box = cameraBox(c.lng, c.lat, from, el.clientWidth, el.clientHeight);
    boxes.set(id, box);
    source.setData(cameraFeatures(points.filter((p) => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3]), id === WEDGES));
  }
}

/** Turn the layer on or off, loading the cameras the first time it's on. */
export function showCameras(map: MLMap, on: boolean) {
  for (const id of CAMERA_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  if (!on) {
    drawnFor.delete(map);
    coming.delete(map);
    return;
  }
  if (drawnFor.has(map)) return;
  const mine = new Map<string, Box>();
  drawnFor.set(map, mine);
  coming.add(map);
  loadCameras()
    .then((points) => {
      const draw = () => {
        // Turned off since, or off and on again: the newer turn draws.
        if (drawnFor.get(map) === mine) drawNear(map, points, mine);
        else map.off("moveend", draw);
      };
      map.on("moveend", draw);
      draw();
    })
    .catch(() => {
      // Offline or not published yet: the layer stays empty, and turning it on again tries again.
      if (drawnFor.get(map) === mine) drawnFor.delete(map);
    })
    .finally(() => {
      coming.delete(map);
      if (map.style) map.triggerRepaint();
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
