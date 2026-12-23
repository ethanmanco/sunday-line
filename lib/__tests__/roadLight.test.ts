import { describe, expect, it } from "vitest";
import { routeOnMap, type RouteStop } from "../dayRoute";
import { lightPoints, spotGlow } from "../roadLight";
import { cumulative, spotFeatures } from "../spots";

type LL = [number, number];
/** A straight road north, this many miles. */
const north = (miles: number): LL[] => [[-84, 35], [-84, 35 + miles / 69]];

describe("the light under a road (plan 99)", () => {
  it("puts points evenly along the road, however far apart its own are", () => {
    const { points, weight } = lightPoints(north(5));
    expect(weight).toBe(1);
    expect(points.length).toBeGreaterThan(120);
    const steps = cumulative(points).map((d, i, all) => (i ? d - all[i - 1] : 0)).slice(1);
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(0.5);
  });
  it("keeps a very long road's light as bright with fewer points", () => {
    const { points, weight } = lightPoints(north(400));
    expect(points.length).toBeLessThanOrEqual(1501);
    expect(weight).toBeGreaterThan(5);
  });
  it("shows nothing for a road with one point", () => {
    expect(lightPoints([[-84, 35]]).points).toEqual([]);
  });
  it("gives each owner's color its turns along a shared spot", () => {
    const line = north(5);
    const [a, b] = spotGlow(line, ["#a78bfa", "#4ade80"]);
    expect(a.points.length + b.points.length).toBe(lightPoints(line).points.length);
    expect(Math.abs(a.points.length - b.points.length)).toBeLessThan(20);
    expect(a.points[0][1]).toBeLessThan(b.points[0][1]);
    expect(a.points.at(-1)![1]).toBeGreaterThan(b.points[0][1]);
    expect(spotGlow(line, ["#2dd4bf"])).toHaveLength(1);
  });
});

describe("a route on the map (plan 99)", () => {
  const stop = (id: string): RouteStop => ({ id, name: id, near: null, state: null, cell: null, miles: 5, line: "_p~iF~ps|U_ulLnnqC", start: [-120.2, 38.5], end: [-120.95, 40.7] });
  it("numbers the roads in order, and only when there is one", () => {
    const icons = (inOrder: boolean) => spotFeatures(routeOnMap([stop("a"), stop("b")], inOrder)).features.map((f) => f.properties?.icon).filter(Boolean);
    expect(icons(true)).toEqual(["stopnum:1", "stopnum:2"]);
    expect(icons(false)).toEqual([]);
  });
});
