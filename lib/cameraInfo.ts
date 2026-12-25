import type { Map as MLMap } from "maplibre-gl";
import { CAMERAS_URL } from "./cameras";

/**
 * What's known about one license plate camera (plan 131). Opened by a tap right
 * on it, close in; the details come from its square's file, written by the
 * weekly job (pipeline/cameras.py) and loaded only then.
 */

/** Cameras answer taps from this zoom on: a few streets across. */
export const CAMERA_TAP_ZOOM = 14;
/** Extra pixels around the dot, for a mouse and for a finger. */
const SLOP = { mouse: 2, touch: 7 };
/** A road or a saved spot this close to the tap wins over the camera. */
const ROAD_PX = 3;

export interface CameraInfo {
  id: number;
  maker: string;
  operator: string;
  mount: string;
  /** When someone last changed it in OpenStreetMap, "2026-11". */
  updated: string;
}

type Pt = { x: number; y: number };

/** The camera right under a tap, or null if there's none, it's too far out, or a road is under it too. */
export function cameraAt(map: MLMap, p: Pt, mouse: boolean, roadLayers: string[]): [number, number] | null {
  if (map.getZoom() < CAMERA_TAP_ZOOM) return null;
  const layers = ["cam-dot", "route-cameras"].filter((id) => map.getLayer(id));
  if (!layers.length) return null;
  const box = (r: number): [[number, number], [number, number]] => [[p.x - r, p.y - r], [p.x + r, p.y + r]];
  const hits = map.queryRenderedFeatures(box(mouse ? SLOP.mouse : SLOP.touch), { layers });
  if (!hits.length || map.queryRenderedFeatures(box(ROAD_PX), { layers: roadLayers }).length) return null;
  const away = (f: (typeof hits)[number]) => {
    const q = map.project([f.properties.x as number, f.properties.y as number]);
    return Math.hypot(q.x - p.x, q.y - p.y);
  };
  const best = hits.reduce((a, b) => (away(b) < away(a) ? b : a));
  return [best.properties.x as number, best.properties.y as number];
}

const files = new Map<string, Promise<{ cameras: unknown[][] }>>();
function load(path: string): Promise<{ cameras: unknown[][] }> {
  let f = files.get(path);
  if (!f) {
    f = fetch(CAMERAS_URL.replace(/cameras\.json$/, path)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${path} ${r.status}`))));
    files.set(path, f);
    f.catch(() => files.delete(path)); // asked for again next time
  }
  return f;
}

/** Cameras this close, in meters, share a pole or a corner: often one for each way traffic goes. */
const TOGETHER_M = 12;
function metersFrom(p: unknown[], [lon, lat]: [number, number]): number {
  return Math.hypot(((p[0] as number) - lon) * Math.cos((lat * Math.PI) / 180), (p[1] as number) - lat) * 111_320;
}

/** The cameras standing at a place: how many, which ways they face, and their details, closest first. What can't be loaded is left out. */
export async function cameraDetails(at: [number, number]): Promise<{ count: number; faces: number[]; info: CameraInfo[] }> {
  const key = `${Math.floor(at[1])}_${Math.floor(at[0])}`;
  const [dots, info] = await Promise.all([`cams/${key}.json`, `cams/info/${key}.json`].map((f) => load(f).then((d) => d.cameras, () => [])));
  const here = (list: unknown[][]) => list.filter((p) => metersFrom(p, at) <= TOGETHER_M).sort((a, b) => metersFrom(a, at) - metersFrom(b, at));
  const dotsHere = here(dots);
  return {
    count: Math.max(1, dotsHere.length),
    faces: [...new Set(dotsHere.flatMap((p) => p.slice(2) as number[]))],
    info: here(info).map(([, , id, maker, operator, mount, updated]) => ({ id, maker, operator, mount, updated }) as CameraInfo),
  };
}

const WAYS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
/** "north and southwest" from degrees. */
export function facing(degrees: number[]): string {
  const eighths = new Set(degrees.map((d) => Math.round((((d % 360) + 360) % 360) / 45) % 8));
  const ways = WAYS.filter((_, i) => eighths.has(i));
  return ways.length > 1 ? `${ways.slice(0, -1).join(", ")} and ${ways[ways.length - 1]}` : ways[0] ?? "";
}

/** "November 2026" from "2026-11". */
export function monthText(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, 15)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) : "";
}
