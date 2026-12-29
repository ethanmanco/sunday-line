// Where things go on a city page's small map (plan 168): the city in the
// middle, north up, its roads as lines with their number in the list.

import type { CityPage } from "./cityPages";
import { decodePolyline } from "./polyline";

export type XY = [x: number, y: number];

export const MAP_SIZE = 360;
/** Half the width of a road's number mark. */
export const MARK = 9.5;

export interface CityMapPlan {
  /** Distance circles around the city. */
  rings: { miles: number; r: number }[];
  lines: { id: string; score: number; points: XY[] }[];
  marks: { id: string; score: number; at: XY; n: number }[];
  towns: { name: string; at: XY }[];
}

const MI = 69.05;

export function cityMap(c: CityPage): CityMapPlan {
  const mid = MAP_SIZE / 2;
  const scale = (mid - MARK - 4) / c.miles; // the edge of the list's circle, with room for a mark
  const cos = Math.cos((c.lat * Math.PI) / 180);
  const xy = ([lng, lat]: [number, number]): XY => [mid + (lng - c.lng) * cos * MI * scale, mid - (lat - c.lat) * MI * scale];
  const lines = c.roads.map((r) => ({ id: r.road.id, score: r.road.scores.overall, points: decodePolyline(r.road.line).map(xy) }));
  const marks = spread(lines.map((l) => l.points[Math.floor(l.points.length / 2)]), nameWidth(c.name)).map((at, i) => ({ id: lines[i].id, score: lines[i].score, at, n: i + 1 }));
  return {
    rings: (c.miles === 75 ? [25, 50, 75] : c.miles === 50 ? [25, 50] : [c.miles]).map((miles) => ({ miles, r: miles * scale })),
    lines,
    marks,
    // A town's name under a pile of marks can't be read: leave it off.
    towns: c.towns.map(([name, lng, lat]) => ({ name, at: xy([lng, lat]) }))
      .filter((t) => !marks.some((m) => Math.abs(m.at[0] - t.at[0]) < MARK + name0(t.name) && m.at[1] - t.at[1] > -MARK - 4 && m.at[1] - t.at[1] < MARK + 13)),
  };
}

/** About half of how wide a town's name is drawn, and the city's own. */
const name0 = (s: string): number => s.length * 2.5;
const nameWidth = (s: string): number => s.length * 3.4;

/**
 * Nudges marks apart until none cover each other, the city's dot, or its name
 * under it (`half` of its width each way), and keeps them on the map.
 */
export function spread(from: XY[], half = 0): XY[] {
  const at = from.map((p): XY => [...p]);
  const gap = MARK * 2 + 1, mid = MAP_SIZE / 2;
  for (let round = 0; round < 200; round++) {
    let moved = false;
    for (let i = 0; i < at.length; i++) {
      for (let j = i + 1; j < at.length; j++) {
        let dx = at[j][0] - at[i][0];
        const dy = at[j][1] - at[i][1];
        if (dx === 0 && dy === 0) dx = 0.1; // two on the same spot: side by side
        const d = Math.hypot(dx, dy);
        if (d >= gap - 0.05) continue;
        const push = (gap - d) / 2 / d;
        at[i][0] -= dx * push; at[i][1] -= dy * push;
        at[j][0] += dx * push; at[j][1] += dy * push;
        moved = true;
      }
      const dx = at[i][0] - mid || 0.1, dy = at[i][1] - mid, d = Math.hypot(dx, dy), clear = MARK + 7;
      if (d < clear - 0.05) {
        at[i] = [mid + (dx / d) * clear, mid + (dy / d) * clear];
        moved = true;
      }
      // On the name: out of it by the shorter way, sideways or down.
      const inX = half + MARK - Math.abs(at[i][0] - mid), inY = mid + 23 + MARK - at[i][1];
      if (half && at[i][1] > mid && inX > 0.05 && inY > 0.05) {
        if (inX < inY) at[i][0] += at[i][0] < mid ? -inX : inX;
        else at[i][1] += inY;
        moved = true;
      }
      at[i] = [clamp(at[i][0]), clamp(at[i][1])];
    }
    if (!moved) break;
  }
  return at;
}

const clamp = (v: number): number => Math.min(MAP_SIZE - MARK - 1, Math.max(MARK + 1, v));
