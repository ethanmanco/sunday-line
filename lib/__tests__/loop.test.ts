import { describe, expect, it } from "vitest";
import { bestLoop, loopList, loopPath, loopPicks, loopReach, moreMinutes, roadsAround, squaresAround } from "../loop";
import type { RoadOnMap } from "../roadData";
import { MAX_TABLE, tablePoints, type Times } from "../trip";

type LL = [number, number];
const home: LL = [-93.5, 35.5];
// Here a degree of longitude is about 56.2 miles.
const at = (x: number, y: number): LL => [home[0] + x / 56.2, home[1] + y / 69];
const road = (id: string, a: LL, b: LL, overall = 80, o: Partial<RoadOnMap> = {}) => ({
  id, name: id, category: "drivers", excluded: [], coords: [a, b], start: a, end: b, speed: { max: 55 },
  length_m: Math.hypot((a[0] - b[0]) * 56.2, (a[1] - b[1]) * 69) * 1609.344, scores: { overall }, ...o,
}) as unknown as RoadOnMap;
/** Times as if you could drive straight anywhere at a mile a minute. */
const straight = (points: LL[]): Times => points.map((a) => points.map((b) => Math.hypot((a[0] - b[0]) * 56.2, (a[1] - b[1]) * 69)));
const near = (roads: RoadOnMap[], far = 40) => roadsAround(roads, home, far);
const table = (n: ReturnType<typeof near>, vias: LL[] = []) => straight(tablePoints(home, home, n, vias));
const ids = (n: ReturnType<typeof near>, picks: number[]) => picks.map((i) => n[i].road.id);

// A square around home: up the west side, across the top, down the east.
const west = road("west", at(-10, 0), at(-10, 10));
const top = road("top", at(-8, 14), at(8, 14));
const east = road("east", at(10, 10), at(10, 0));

describe("where to look", () => {
  it("goes no farther than half the time gets you", () => {
    expect(loopReach({ total: 120, out: 100 })).toBe(50);
    expect(loopReach({ total: 480, out: 30 })).toBe(30);
  });
  it("takes every square within reach", () => {
    expect(squaresAround(home, 10)).toEqual(["35_-94"]);
    expect(squaresAround(home, 40).sort()).toEqual(["34_-93", "34_-94", "34_-95", "35_-93", "35_-94", "35_-95", "36_-93", "36_-94", "36_-95"].sort());
  });
});

describe("roadsAround", () => {
  it("leaves out dull, short, closed, gravel and faraway roads", () => {
    const [a, b] = [at(5, 5), at(5, 12)];
    const n = near([west, road("dull", a, b, 40), road("short", at(5, 5), at(5, 6)), road("far", at(0, 50), at(5, 50)),
      road("closed", a, b, 90, { excluded: ["closed"] } as Partial<RoadOnMap>), road("gravel", a, b, 90, { category: "gravel" } as Partial<RoadOnMap>)]);
    expect(n.map((r) => r.road.id)).toEqual(["west"]);
  });
  it("keeps to one table, with roads on every side of home", () => {
    const lots = Array.from({ length: 60 }, (_, i) => road(`north ${i}`, at(i / 10, 8), at(i / 10, 16), 85));
    const n = near([...lots, road("south", at(0, -20), at(0, -26), 60)]);
    expect(tablePoints(home, home, n)).toHaveLength(2 + n.length * 2);
    expect(2 + n.length * 2).toBeLessThanOrEqual(MAX_TABLE);
    expect(n.map((r) => r.road.id)).toContain("south");
  });
});

describe("bestLoop", () => {
  it("goes around, not out and back", () => {
    const n = near([west, top, east]);
    const t = table(n);
    const mix = bestLoop(t, n, 120);
    expect(ids(n, mix).sort()).toEqual(["east", "top", "west"]);
    const { legs, minutes } = loopPath(t, n, mix);
    // Either way around, with the top in the middle.
    expect(n[legs[1].i].road.id).toBe("top");
    expect(minutes).toBeLessThan(75);
  });
  it("keeps to the time", () => {
    const n = near([west, top, east]);
    const t = table(n);
    for (const total of [30, 45, 60, 90]) expect(loopPath(t, n, bestLoop(t, n, total)).minutes).toBeLessThanOrEqual(total);
    expect(bestLoop(t, n, 15)).toEqual([]);
  });
  it("would rather come home another way than drive one more road out and back", () => {
    // The same road again just beside the first, or a slightly lesser one on the way around.
    const beside = road("beside", at(-10, 25), at(-10, 32), 74);
    const around = road("around", at(12, 25), at(12, 18), 73);
    const first = road("first", at(-10, 5), at(-10, 24));
    const n = near([first, beside, around]);
    expect(ids(n, bestLoop(table(n), n, 85))).toEqual(["first", "around"]);
  });
  it("holds no more than fit in Google Maps", () => {
    const n = near(Array.from({ length: 20 }, (_, i) => road(`r${i}`, at(-20 + i * 2, 5), at(-20 + i * 2, 9))));
    expect(bestLoop(table(n), n, 480)).toHaveLength(loopPicks(0));
    expect(loopPicks(3)).toBe(6);
    expect(loopPicks(5)).toBe(4);
  });
  it("fits the roads in around a stop of their own", () => {
    const n = near([west, east]);
    const t = table(n, [at(0, 12)]);
    const { order, minutes } = loopPath(t, n, bestLoop(t, n, 120, 1), 1);
    expect(order).toHaveLength(3);
    expect(order[1]).toEqual({ via: 0 });
    expect(minutes).toBeLessThan(120);
  });
});

describe("changing the loop", () => {
  const n = near([west, top, east]);
  const t = table(n);
  const [w, up, e] = ["west", "top", "east"].map((id) => n.findIndex((r) => r.road.id === id));
  it("says what one more road adds", () => {
    const less = loopPath(t, n, [w, e]);
    expect(moreMinutes(t, n, less.order, up)).toBeCloseTo(loopPath(t, n, [w, up, e]).minutes - less.minutes, 0);
  });
  it("lists the loop's roads, then the others within the time", () => {
    const list = loopList(t, n, [w], 70);
    expect(list[0]).toEqual({ i: w, added: 0, pick: true });
    expect(list.slice(1).map((d) => d.i).sort()).toEqual([up, e].sort());
    expect(loopList(t, n, [w], 25)).toHaveLength(1);
  });
  it("is nothing without roads", () => {
    expect(loopPath(t, n, [])).toEqual({ order: [], legs: [], minutes: 0 });
  });
});
