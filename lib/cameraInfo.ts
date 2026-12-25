import type { Map as MLMap } from "maplibre-gl";
import { CAMERAS_URL, WEDGE_ZOOM, type Point } from "./cameras";

/**
 * What's known about one license plate camera (plan 131). Opened by a tap right
 * on it, once the way it faces is drawn; the details come from its square's file, written by the
 * weekly job (pipeline/cameras.py) and loaded only then.
 */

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
  /** What it watches: "traffic", "parking". */
  zone: string;
}

type Pt = { x: number; y: number };

/** The camera right under a tap, or null if there's none, it's too far out, or a road is under it too. The road or spot already `open` doesn't count: a tap on it does nothing. */
export function cameraAt(map: MLMap, p: Pt, mouse: boolean, roadLayers: string[], open: (string | null | undefined)[] = []): [number, number] | null {
  if (map.getZoom() < WEDGE_ZOOM) return null;
  const layers = ["cam-dot", "route-cameras"].filter((id) => map.getLayer(id));
  if (!layers.length) return null;
  const box = (r: number): [[number, number], [number, number]] => [[p.x - r, p.y - r], [p.x + r, p.y + r]];
  const hits = map.queryRenderedFeatures(box(mouse ? SLOP.mouse : SLOP.touch), { layers });
  if (!hits.length || map.queryRenderedFeatures(box(ROAD_PX), { layers: roadLayers }).some((f) => !open.includes(f.properties.id as string))) return null;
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

/** The cameras standing at a place: where and how many, which ways they face, and their details, closest first. What can't be loaded is left out. */
export async function cameraDetails(at: [number, number]): Promise<{ spots: Point[]; count: number; faces: number[]; info: CameraInfo[] }> {
  const key = `${Math.floor(at[1])}_${Math.floor(at[0])}`;
  const [dots, info] = await Promise.all([`cams/${key}.json`, `cams/info/${key}.json`].map((f) => load(f).then((d) => d.cameras, () => [])));
  const here = (list: unknown[][]) => list.filter((p) => metersFrom(p, at) <= TOGETHER_M).sort((a, b) => metersFrom(a, at) - metersFrom(b, at));
  const dotsHere = here(dots);
  return {
    spots: dotsHere as Point[],
    count: Math.max(1, dotsHere.length),
    faces: [...new Set(dotsHere.flatMap((p) => p.slice(2) as number[]))],
    info: here(info).map(([, , id, maker, operator, mount, updated, zone]) => ({ id, maker, operator, mount, updated, zone: zone ?? "" }) as CameraInfo),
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

/** Room to leave around a picked camera, in pixels, for what it sees. */
const ROOM = 56;
/** Slide the map if the camera ended up under its own card, or on a phone under the sheet or the search. */
export function clearOfCard(map: MLMap, at: [number, number], above: number, below: number) {
  const box = map.getContainer().getBoundingClientRect();
  const card = map.getContainer().parentElement?.querySelector(".camera-card")?.getBoundingClientRect();
  if (!card) return;
  const p = map.project(at);
  const c = { left: card.left - box.left, right: card.right - box.left, top: card.top - box.top, bottom: card.bottom - box.top };
  if (card.width < box.width * 0.6) {
    // Beside the card, on a wide screen.
    if (p.x < c.right + ROOM && p.y < c.bottom + ROOM && p.y > c.top - ROOM) map.panBy([p.x - (c.right + ROOM * 1.5), 0], { duration: 300 });
    return;
  }
  const [lo, hi] = c.top < box.height / 2 - 40 ? [c.bottom, box.height - below] : [above, c.top];
  if (p.y < lo + ROOM || p.y > hi - ROOM) map.panBy([0, p.y - (lo + hi) / 2], { duration: 300 });
}
