import { describe, expect, it } from "vitest";
import { addressAsked, addressHits } from "../address";
import { askLimit } from "../askLimit";
import { keepWhole, tripPoints } from "../tripPlaces";

type LL = [number, number];
const west: LL = [-94, 35];
const east: LL = [-93, 35];
// About 11 miles, drawn from east to west.
const line: LL[] = [[-93.4, 35], [-93.5, 35], [-93.6, 35]];

describe("a road picked as a place on a trip", () => {
  it("leaves towns as they are", () => {
    expect(tripPoints([{ point: west }, { point: [-93.5, 35.1] }, { point: east }])).toEqual({ from: west, vias: [[-93.5, 35.1]], to: east, roads: [] });
  });
  it("is driven end to end on the way, in the handier direction", () => {
    const p = tripPoints([{ point: west }, { point: line[0], line }, { point: east }]);
    expect(p.vias).toHaveLength(2);
    // Going east, so against the way it's drawn, and just inside both ends.
    expect(p.vias[0][0]).toBeGreaterThan(-93.6);
    expect(p.vias[0][0]).toBeLessThan(-93.59);
    expect(p.vias[1][0]).toBeLessThan(-93.4);
    expect(p.roads).toEqual([{ via: 0, end: false }]);
    expect(tripPoints([{ point: east }, { point: line[0], line }, { point: west }]).vias[0][0]).toBeGreaterThan(-93.41);
  });
  it("is driven to its far end as the destination", () => {
    const p = tripPoints([{ point: west }, { point: [-93.7, 35.1] }, { point: line[0], line }]);
    expect(p.vias).toHaveLength(2);
    expect(p.to).toEqual([-93.4, 35]);
    expect(p.roads).toEqual([{ via: 1, end: true }]);
  });
  it("is left from the handier end as the start", () => {
    const p = tripPoints([{ point: line[2], line }, { point: east }]);
    expect(p.from[0]).toBeGreaterThan(-93.41);
    expect(p).toMatchObject({ vias: [], to: east, roads: [] });
  });
  it("has no other road fitted in halfway", () => {
    const ones = Array.from({ length: 6 }, () => Array.from({ length: 6 }, () => 1));
    // Start, end, one road's two ends, then two stops that are one picked road.
    const t = keepWhole(ones, [{ via: 0, end: false }], 2);
    expect(t[4]).toEqual([null, null, null, null, null, 1]);
    expect(t.map((row) => row[5])).toEqual([null, null, null, null, 1, null]);
    expect(t[0][4]).toBe(1);
    expect(t[5][1]).toBe(1);
    const end = keepWhole(ones, [{ via: 1, end: true }], 2);
    expect(end.map((row) => row[1])).toEqual([null, null, null, null, null, 1]);
    expect(ones[4][0]).toBe(1);
  });
});

describe("street addresses", () => {
  it("only asks for what can be one", () => {
    expect(addressAsked({ address: "  600  Dulany St, Alexandria, VA " })).toBe("600 Dulany St, Alexandria, VA");
    expect(addressAsked({ address: "12\u0000 Main St <b>" })).toBe("12 Main St b");
    for (const bad of [null, {}, { address: 5 }, { address: "Dallas" }, { address: "12345678" }, { address: `1 ${"a".repeat(200)}` }]) expect(addressAsked(bad)).toBeNull();
  });
  it("reads the answer, and nothing else", () => {
    const m = { matchedAddress: "350 5TH AVE NW, NEW YORK, NY, 10118", coordinates: { x: -73.985075577551, y: 40.747850846857 } };
    expect(addressHits({ result: { addressMatches: [m, m, { matchedAddress: 3 }] } })).toEqual([{ label: "350 5th Ave NW, New York, NY 10118", point: [-73.98508, 40.74785] }]);
    expect(addressHits({ result: { addressMatches: [] } })).toEqual([]);
    expect(addressHits(null)).toEqual([]);
  });
});

describe("askLimit", () => {
  it("stops one address after its share, and not the others", () => {
    const over = askLimit(2);
    const from = (ip: string) => new Request("https://x.test", { headers: { "x-forwarded-for": ip } });
    expect([over(from("1.1.1.1")), over(from("1.1.1.1")), over(from("1.1.1.1")), over(from("2.2.2.2"))]).toEqual([false, false, true, false]);
  });
});
