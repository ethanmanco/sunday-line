import { describe, expect, it } from "vitest";
import { bestMix, bestPath, covered, detours, minutes, roadsNear, squaresAlong, tablePoints, tripLinks, tripStops, type Times } from "../trip";
import type { RoadOnMap } from "../roadData";

type LL = [number, number];
// Along 35 north, a degree of longitude is about 56.6 miles.
const route: LL[] = [[-94, 35], [-93, 35]];
const road = (id: string, coords: LL[], overall = 80, o: Partial<RoadOnMap> = {}) => ({
  id, name: id, category: "drivers", excluded: [], coords, start: coords[0], end: coords[coords.length - 1], speed: { max: 55 },
  length_m: coords.slice(1).reduce((t, p, i) => t + Math.hypot((p[0] - coords[i][0]) * 56.6, (p[1] - coords[i][1]) * 69), 0) * 1609.344,
  scores: { overall }, ...o,
}) as unknown as RoadOnMap;

/** Times as if you could drive straight anywhere at a mile a minute. */
const straight = (points: LL[]): Times => points.map((a) => points.map((b) => Math.hypot((a[0] - b[0]) * 56.6, (a[1] - b[1]) * 69)));

const onIt = road("on it", [[-93.8, 35], [-93.7, 35]]);
const close = road("close", [[-93.6, 35.05], [-93.5, 35.05]]);
const further = road("further", [[-93.3, 35.15], [-93.2, 35.15]]);

describe("squaresAlong", () => {
  it("takes the squares the route runs through and the ones in reach", () => {
    expect(squaresAlong([[-93.9, 35.5], [-92.6, 35.5]], 30).sort()).toEqual(["35_-93", "35_-94", "35_-95"].sort());
    expect(squaresAlong([[-93.5, 35.02], [-93.4, 35.02]], 30)).toContain("34_-94");
  });
});

describe("roadsNear", () => {
  it("tells roads already on the way from ones near it", () => {
    const { onWay, near } = roadsNear([onIt, close, further], route, 30);
    expect(onWay.map((r) => r.road.id)).toEqual(["on it"]);
    expect(near.map((r) => r.road.id)).toEqual(["close", "further"]);
  });
  it("leaves out short, poor, gravel and faraway roads", () => {
    const bad = [
      road("short", [[-93.6, 35.05], [-93.58, 35.05]]), road("poor", close.coords as LL[], 60), road("gravel", close.coords as LL[], 90, { category: "gravel" } as Partial<RoadOnMap>),
      road("closed", close.coords as LL[], 90, { excluded: ["closed"] } as Partial<RoadOnMap>), road("far", [[-93.6, 36], [-93.5, 36]]),
    ];
    expect(roadsNear(bad, route, 30)).toEqual({ onWay: [], near: [] });
  });
});

describe("covered", () => {
  it("says how much of a road a route drives", () => {
    expect(covered([[-93.8, 35], [-93.7, 35]], route)).toBe(1);
    expect(covered([[-93.8, 35.1], [-93.7, 35.1]], route)).toBe(0);
    expect(covered([[-93.1, 35], [-92.9, 35]], route)).toBeCloseTo(0.5, 1);
  });
});

describe("planning", () => {
  const { near } = roadsNear([close, further], route, 30);
  const t = straight(tablePoints(route[0], route[1], near));
  it("puts roads in the quickest order and direction", () => {
    const { legs, added } = bestPath(t, near, [1, 0]);
    expect(legs).toEqual([{ i: 0, reversed: false }, { i: 1, reversed: false }]);
    expect(added).toBeGreaterThan(0);
    // The other way round, the same roads are driven backwards.
    const back = straight(tablePoints(route[1], route[0], near));
    expect(bestPath(back, near, [0, 1]).legs).toEqual([{ i: 1, reversed: true }, { i: 0, reversed: true }]);
  });
  it("counts the road's own length when there's a quicker way between its ends", () => {
    const loop = road("loop", [[-93.6, 35.05], [-93.6, 35.25], [-93.59, 35.05]]);
    const n = roadsNear([loop], route, 30).near;
    // Out and back is about 28 miles, 30 minutes at 55 mph, though its ends are half a mile apart.
    expect(bestPath(straight(tablePoints(route[0], route[1], n)), n, [0]).added).toBeGreaterThan(28);
  });
  it("keeps the picks inside the time to spare", () => {
    const all = detours(t, near, 30);
    expect(all.map((d) => d.i)).toEqual([0, 1]);
    expect(bestMix(t, near, all, 30)).toEqual([0, 1]);
    const alone = bestPath(t, near, [0]).added;
    expect(bestMix(t, near, detours(t, near, alone + 0.1), alone + 0.1)).toEqual([0]);
    expect(bestMix(t, near, [], 30)).toEqual([]);
  });
  it("leaves out a short road that costs more than it's worth", () => {
    const n = roadsNear([road("short hop", [[-93.6, 35.15], [-93.56, 35.15]], 70)], route, 60).near;
    const times = straight(tablePoints(route[0], route[1], n)).map((row) => row.map((v) => v! * 3));
    expect(bestPath(times, n, [0]).added).toBeLessThan(60);
    expect(detours(times, n, 60)).toEqual([]);
  });
  it("leaves out a road there's no way to", () => {
    const cut = t.map((row, a) => row.map((v, b) => (a >= 4 || b >= 4 ? null : v)));
    expect(detours(cut, near, 60).map((d) => d.i)).toEqual([0]);
  });
});

describe("directions", () => {
  const { near } = roadsNear([close], route, 30);
  it("stops just past the turn, and again before the far end for a road that needs holding", () => {
    const legs = [{ i: 0, reversed: false }];
    const one = tripStops(near, legs, new Set());
    expect(one).toHaveLength(1);
    expect(one[0][0]).toBeGreaterThan(-93.6);
    expect(one[0][0]).toBeLessThan(-93.59);
    expect(tripStops(near, legs, new Set(["close"]))).toHaveLength(2);
    const [google, apple] = tripLinks(one, route[1]);
    expect(google.href).toContain("destination=35.00000,-93.00000&waypoints=35.05000%2C-93.59");
    expect(apple.href).toContain("&waypoint=35.05000,-93.59");
  });
  it("has no empty waypoints without roads", () => {
    expect(tripLinks([], route[1])[0].href).not.toContain("waypoints");
  });
  it("writes minutes the way people say them", () => {
    expect([minutes(45), minutes(60), minutes(185.4), minutes(-2)]).toEqual(["45 min", "1 h", "3 h 5 min", "0 min"]);
  });
});
