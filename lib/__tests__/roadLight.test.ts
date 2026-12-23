import { describe, expect, it } from "vitest";
import { routeOnMap, type RouteStop } from "../dayRoute";
import { spotFeatures } from "../spots";

describe("a route on the map (plan 99)", () => {
  const stop = (id: string): RouteStop => ({ id, name: id, near: null, state: null, cell: null, miles: 5, line: "_p~iF~ps|U_ulLnnqC", start: [-120.2, 38.5], end: [-120.95, 40.7] });
  it("numbers the roads in order, and only when there is one", () => {
    const icons = (inOrder: boolean) => spotFeatures(routeOnMap([stop("a"), stop("b")], inOrder)).features.map((f) => f.properties?.icon).filter(Boolean);
    expect(icons(true)).toEqual(["stopnum:1", "stopnum:2"]);
    expect(icons(false)).toEqual([]);
  });
  it("puts a ring around each road only when asked", () => {
    const bands = (on: boolean) => spotFeatures(routeOnMap([stop("a"), stop("b")]), { bands: on }).features.filter((f) => f.properties?.band).length;
    expect(bands(true)).toBe(2);
    expect(bands(false)).toBe(0);
  });
});
