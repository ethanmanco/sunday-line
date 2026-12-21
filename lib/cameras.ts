import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";
import { CELLS_BASE } from "./roadData";

/**
 * License plate cameras (plan 53): the cameras DeFlock volunteers map in
 * OpenStreetMap, as a layer you turn on in Map look. A weekly job in the
 * sunday-line-data repo writes cameras.json; nothing loads until the layer is on.
 * Each camera is a dot, with a wedge for each way it faces once you're close.
 */

export const CAMERAS_URL = process.env.NEXT_PUBLIC_CAMERAS_URL || `${CELLS_BASE}/cameras.json`;
const KEY = "sl-cameras";
const SOURCE = "cameras";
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
    attribution: 'Cameras: <a href="https://deflock.org" target="_blank" rel="noopener">DeFlock</a>, OpenStreetMap contributors',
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
    id: "cam-dot", type: "circle", source: SOURCE, minzoom: 8,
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
