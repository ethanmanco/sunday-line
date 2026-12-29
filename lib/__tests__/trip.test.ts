import { describe, expect, it } from "vitest";
import { bestMix, bestPath, covered, detours, listed, MAX_TABLE, maxPicks, minutes, roadsNear, reach, squaresAlong, tablePoints, tripLinks, tripStops, type Times } from "../trip";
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
  it("looks no farther than 45 miles off, and skips no square on the way there", () => {
    expect(reach(30)).toBe(15);
    expect(reach(180)).toBe(45);
    // In Alaska 45 miles is more than one square across.
    const far = squaresAlong([[-149.05, 64.5], [-149.04, 64.5]], 180);
    expect(far).toEqual(expect.arrayContaining(["64_-151", "64_-150", "64_-149", "64_-148"]));
  });
});

describe("roadsNear", () => {
  it("tells roads already on the way from ones near it", () => {
    const { onWay, near } = roadsNear([onIt, close, further], route, 30);
    expect(onWay.map((r) => r.road.id)).toEqual(["on it"]);
    expect(near.map((r) => r.road.id)).toEqual(["close", "further"]);
  });
  it("keeps the pieces of one road together", () => {
    const piece = (id: string, west: number, long: number, off: number) => road(id, [[west, 35 + off], [west + long, 35 + off]], 60, { ref: id.split(" ")[0] } as Partial<RoadOnMap>);
    const { near } = roadsNear([piece("LA157 1", -93.6, 0.2, 0.1), piece("LA157 2", -93.38, 0.04, 0.1), piece("LA2 1", -93.6, 0.15, 0.1)], route, 30);
    expect(near.map((r) => r.road.id)).toEqual(["LA157 1", "LA157 2", "LA2 1"]);
  });
  it("leaves out short, gravel, closed and faraway roads", () => {
    const bad = [
      road("short", [[-93.6, 35.05], [-93.58, 35.05]]), road("gravel", close.coords as LL[], 90, { category: "gravel" } as Partial<RoadOnMap>),
      road("closed", close.coords as LL[], 90, { excluded: ["closed"] } as Partial<RoadOnMap>), road("far", [[-93.6, 36], [-93.5, 36]]),
    ];
    expect(roadsNear(bad, route, 30)).toEqual({ onWay: [], near: [], less: [] });
  });
});

describe("lesser roads (plan 155)", () => {
  const along = (n: { road: RoadOnMap }[]) => n.map((r) => r.road.id);
  /** A road `off` degrees north of the route: 0.1 adds about two minutes here, 0.2 about eight. */
  const beside = (id: string, off: number, score: number, west = -93.6) => road(id, [[west, 35 + off], [west + 0.1, 35 + off]], score);
  it("lists the ones the fastest way drives, whatever they score", () => {
    const { onWay } = roadsNear([road("51", [[-93.8, 35], [-93.7, 35]], 51), road("38", [[-93.4, 35], [-93.3, 35]], 38)], route, 30);
    expect(along(onWay)).toEqual(["51", "38"]);
  });
  it("counts a road the trip ends partway along, for the miles driven", () => {
    const { onWay, less } = roadsNear([road("on past", [[-93.1, 35], [-92.9, 35]], 51), road("barely", [[-93.02, 35], [-92.8, 35]], 51)], route, 30);
    expect(along(onWay)).toEqual(["on past"]);
    expect(onWay[0].part).toBeCloseTo(5.7, 0);
    expect(along(less)).toEqual(["barely"]);
  });
  it("takes a 45 to 54 for up to five minutes more, and anything less for two", () => {
    const { near, less } = roadsNear([beside("50 close", 0.12, 50), beside("50 far", 0.2, 50), beside("40 close", 0.05, 40), beside("40 far", 0.12, 40), beside("60 far", 0.2, 60)], route, 180);
    const n = [...near, ...less];
    const t = straight(tablePoints(route[0], route[1], n));
    const added = Object.fromEntries(n.map((r, i) => [r.road.id, bestPath(t, n, [i]).added]));
    expect(added["50 close"]).toBeLessThan(5);
    expect(added["50 far"]).toBeGreaterThan(5);
    expect(added["40 close"]).toBeLessThan(2);
    expect(detours(t, n, 180).map((d) => n[d.i].road.id)).toEqual(["60 far", "50 close", "40 close"]);
  });
  it("adds them to the trip only after the better roads", () => {
    const { near, less } = roadsNear([beside("free", 0.001, 54, -93.9), beside("good", 0.1, 60)], route, 60);
    const n = [...less, ...near];
    const t = straight(tablePoints(route[0], route[1], n));
    expect(bestMix(t, n, detours(t, n, 60), 60).map((i) => n[i].road.id)).toEqual(["good", "free"]);
  });
  it("keeps them apart from the better roads, a table's worth at most", () => {
    const { near, less } = roadsNear([...Array.from({ length: 40 }, (_, k) => beside(`less ${k}`, 0.01 + k / 1000, 50)), beside("good", 0.05, 60)], route, 60);
    expect(along(near)).toEqual(["good"]);
    expect(less).toHaveLength(28);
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
  it("lists a short road that costs more than it's worth, but doesn't pick it", () => {
    const n = roadsNear([road("short hop", [[-93.6, 35.15], [-93.56, 35.15]], 70)], route, 60).near;
    const times = straight(tablePoints(route[0], route[1], n)).map((row) => row.map((v) => v! * 10));
    expect(bestPath(times, n, [0]).added).toBeLessThan(60);
    const all = detours(times, n, 60);
    expect(all.map((d) => [d.i, d.pick])).toEqual([[0, false]]);
    expect(bestMix(times, n, all, 60)).toEqual([]);
    // Over the time to spare, it's not listed at all.
    expect(detours(times, n, all[0].added - 1)).toEqual([]);
  });
  it("takes a longer detour with more time to spare", () => {
    // Flat country: one middling road, 20 minutes out of the way.
    const n = roadsNear([road("county road", [[-93.6, 35.2], [-93.54, 35.2]], 66)], route, 180).near;
    const slow = straight(tablePoints(route[0], route[1], n)).map((row) => row.map((v) => v! * 3));
    const { added } = bestPath(slow, n, [0]);
    expect(added).toBeGreaterThan(17);
    expect(added).toBeLessThan(30);
    expect(detours(slow, n, added - 1)).toEqual([]);
    expect(detours(slow, n, 180).map((d) => [d.i, d.pick])).toEqual([[0, true]]);
  });
  it("shows a road as soon as it fits the time to spare (plan 156)", () => {
    // Shreveport to Dorcheat Road: 3.7 miles of LA 157 scoring 59, for 18 minutes.
    const n = roadsNear([road("LA 157", [[-93.6, 35.1], [-93.535, 35.1]], 59)], route, 30).near;
    const { added } = bestPath(straight(tablePoints(route[0], route[1], n)), n, [0]);
    const slow = straight(tablePoints(route[0], route[1], n)).map((row) => row.map((v) => (v! * 18) / added));
    expect(detours(slow, n, 15)).toEqual([]);
    for (const spare of [30, 60, 90, 180]) expect(bestMix(slow, n, detours(slow, n, spare), spare)).toEqual([0]);
  });
  it("spends plenty of time on the better road, not on a short one that costs nothing", () => {
    const n = roadsNear([road("nearby", [[-93.9, 35.03], [-93.86, 35.03]], 62), road("the good one", [[-93.6, 35.15], [-93.3, 35.15]], 75)], route, 180).near;
    const times = straight(tablePoints(route[0], route[1], n));
    expect(n[bestMix(times, n, detours(times, n, 180), 180)[0]].road.id).toBe("the good one");
  });
  it("lists ten, and never leaves out one that's in the trip", () => {
    const n = Array.from({ length: 14 }, (_, k) => ({ road: road(`r${k}`, close.coords as LL[], k === 13 ? 50 : 60), miles: 5, worth: 50 }));
    const all = n.map((_, i) => ({ i, added: 5, pick: true }));
    expect(listed(n, all, [0, 12]).map((d) => d.i)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 13]);
  });
  it("takes the next piece of the same back road once the trip goes that way", () => {
    // Two pieces end to end, a long way over: the second costs nothing after the first.
    const n = roadsNear([road("piece 1", [[-93.6, 35.1], [-93.55, 35.1]], 59), road("piece 2", [[-93.55, 35.1], [-93.51, 35.1]], 58)], route, 30).near;
    const pts = tablePoints(route[0], route[1], n);
    const slow = straight(pts).map((row, a) => row.map((v, b) => v! + ((a < 2) !== (b < 2) ? 6 : 0)));
    const all = detours(slow, n, 30);
    expect(all.map((d) => d.pick)).toEqual([true, false]);
    expect(bestMix(slow, n, all, 30)).toEqual([0, 1]);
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
  it("keeps the person's own stops in their order, with the roads fitted in around them", () => {
    const n = roadsNear([close, further], route, 30, 2).near;
    // A town between the two roads, then one past both.
    const vias: LL[] = [[-93.4, 34.95], [-93.1, 35]];
    const t = straight(tablePoints(route[0], route[1], n, vias));
    const { order, legs, added } = bestPath(t, n, [1, 0], 2);
    expect(order).toEqual([{ i: 0, reversed: false }, { via: 0 }, { i: 1, reversed: false }, { via: 1 }]);
    expect(legs).toHaveLength(2);
    // Counted over the same stops without the roads.
    expect(added).toBeGreaterThan(0);
    expect(added).toBeLessThan(40);
    expect(bestPath(t, n, [], 2)).toEqual({ legs: [], order: [{ via: 0 }, { via: 1 }], added: 0 });
    const stops = tripStops(n, order, new Set(), vias);
    expect([stops[1], stops[3]]).toEqual(vias);
    // A stop on the far side of the trip has to be driven back from.
    const back = straight(tablePoints(route[0], route[1], n, [vias[1], vias[0]]));
    expect(bestPath(back, n, [0], 2).order.filter((s) => "via" in s)).toEqual([{ via: 0 }, { via: 1 }]);
  });
  it("leaves room for them in what the services take", () => {
    for (const v of [0, 1, 2, 3]) expect(maxPicks(v) * 2 + v).toBeLessThanOrEqual(9);
    const many = Array.from({ length: 40 }, (_, k) => road(`r${k}`, [[-93.6, 35.05 + k / 1000], [-93.5, 35.05 + k / 1000]]));
    for (const v of [0, 1, 2, 3]) expect(tablePoints(route[0], route[1], roadsNear(many, route, 30, v).near).length + v).toBeLessThanOrEqual(MAX_TABLE);
  });
  it("has no empty waypoints without roads", () => {
    expect(tripLinks([], route[1])[0].href).not.toContain("waypoints");
  });
  it("writes minutes the way people say them", () => {
    expect([minutes(45), minutes(60), minutes(185.4), minutes(-2)]).toEqual(["45 min", "1 h", "3 h 5 min", "0 min"]);
  });
});
