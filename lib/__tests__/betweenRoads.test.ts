import { afterEach, describe, expect, it, vi } from "vitest";
import { goAround, holdPoints, legLine, wayBetween } from "../betweenRoads";
import { googleParts, linkPoints, type RouteStop } from "../dayRoute";
import { encodePolyline } from "../spots";
import type { route } from "../tripApi";

type LL = [number, number];
type Router = typeof route;

// Two roads running north, 0.1 degrees apart, and a street straight across with a camera on it.
const road = (id: string, x: number): RouteStop => {
  const line: LL[] = [[x, 35], [x, 35.05], [x, 35.1]];
  return { id, name: id, near: null, state: null, cell: null, start: line[0], end: line[2], line: encodePolyline(line), miles: 7 };
};
const a = road("a", -92), b = { ...road("b", -91.9), reversed: true };
const CAMERA: LL = [-91.95, 35.1];
const ON_ROAD: LL = [-92, 35.02];

/** A pretend town: straight across at 35.1, or up around by 35.13. */
const across = (from: LL, to: LL): LL[] => [from, [-91.98, 35.1], [-91.92, 35.1], to];
const around = (from: LL, to: LL): LL[] => [from, [-91.98, 35.1], [-91.98, 35.13], [-91.92, 35.13], [-91.92, 35.1], to];
const router = (obeys = true) => vi.fn<Router>(async (points, _signal, avoid) => {
  const line: LL[] = [points[0]];
  const at = [0];
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1], q = points[i];
    if (p[0] === -92 && p[1] < 35.1 && q[0] !== -92) line.push([-92, 35.1]);
    const from = line[line.length - 1];
    const crosses = from[0] === -92 && q[0] === -91.9;
    const high = obeys && q[1] > 35.11;
    if (crosses) line.push(...(avoid ? around(from, [-91.9, 35.1]) : across(from, [-91.9, 35.1])).slice(1));
    else if (high) line.push([-91.98, 35.1], [-91.98, 35.13]);
    else if (p[1] > 35.11 && obeys) line.push([-91.92, 35.13], [-91.92, 35.1], [-91.9, 35.1]);
    line.push(q);
    at.push(line.length - 1);
  }
  return { line, at, minutes: avoid || line.some((x) => x[1] > 35.11) ? 20 : 12, miles: 1 };
});

afterEach(() => vi.unstubAllGlobals());
function cameras(list: LL[]) {
  vi.stubGlobal("fetch", async (url: string) => ({ ok: true, json: async () => (url.endsWith("index.json") ? { squares: { "35_-92": 1, "34_-92": 1, "35_-93": 1 } } : url.includes("35_-92.") ? { cameras: list } : { cameras: [] }) }));
}
const signal = new AbortController().signal;

describe("the way between a route's roads", () => {
  it("counts the cameras on it, not the ones on the roads", async () => {
    cameras([CAMERA, ON_ROAD]);
    const now = await wayBetween([a, b], "one", [ON_ROAD], signal, router());
    expect(now.cameras).toEqual([CAMERA]);
  });

  it("finds the leg from one road to the next", async () => {
    cameras([CAMERA]);
    const now = await wayBetween([a, b], "ends", [], signal, router());
    const leg = legLine(now.way, linkPoints([a, b], "ends"), 0);
    expect(leg[0]).toEqual([-92, 35.1]);
    expect(leg[leg.length - 1]).toEqual([-91.9, 35.1]);
  });

  it("goes around with a stop on the other way, and puts it in the links", async () => {
    cameras([CAMERA, ON_ROAD]);
    const ask = router();
    const now = await wayBetween([a, b], "one", [ON_ROAD], signal, ask);
    const way = await goAround([a, b], "one", now, [ON_ROAD], signal, ask);
    expect(way?.cameras).toEqual([]);
    // The road's own camera is never one to avoid.
    expect(ask.mock.calls.find((c) => c[2])?.[2]).toEqual([CAMERA]);
    const held = way!.via.get(0)!;
    expect(held).toHaveLength(1);
    expect(held[0][1]).toBeCloseTo(35.13);
    const link = new URL(googleParts([a, b], null, "one", way!.via)[0].href);
    expect(link.searchParams.get("waypoints")?.split("|")).toHaveLength(3);
    expect(link.searchParams.get("waypoints")?.split("|")[1]).toBe(`${held[0][1].toFixed(5)},${held[0][0].toFixed(5)}`);
  });

  it("leaves the directions alone when it doesn't help", async () => {
    cameras([CAMERA]);
    // A maps app that never takes the way around.
    const ask = vi.fn<Router>(async (points, s, avoid) => {
      if (avoid) return router()(points, s, avoid);
      const w = await router()([a.start, b.start], s);
      return { ...w, at: points.map((_, i) => Math.min(i, w.line.length - 1)) };
    });
    const now = { ...(await wayBetween([a, b], "one", [], signal, router())) };
    expect(await goAround([a, b], "one", now, [], signal, ask)).toBeNull();
  });
});

describe("holdPoints", () => {
  it("is the middle of a stretch that misses a camera, and nothing for one that misses none", () => {
    const fine = (line: LL[]) => line.slice(1).flatMap((q, i) => Array.from({ length: 60 }, (_, k): LL => [line[i][0] + ((q[0] - line[i][0]) * k) / 60, line[i][1] + ((q[1] - line[i][1]) * k) / 60]));
    const usual = fine(across([-92, 35.1], [-91.9, 35.1])), other = fine(around([-92, 35.1], [-91.9, 35.1]));
    expect(holdPoints(usual, usual, [CAMERA])).toEqual([]);
    expect(holdPoints(usual, other, [])).toEqual([]);
    const at = holdPoints(usual, other, [CAMERA]);
    expect(at).toHaveLength(1);
    expect(other[at[0]][0]).toBeCloseTo(-91.95, 1);
    expect(other[at[0]][1]).toBeCloseTo(35.13);
  });
});
