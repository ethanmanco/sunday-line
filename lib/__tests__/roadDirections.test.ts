import { describe, expect, it } from "vitest";
import { pastTurn, pointAlong, roadLinks } from "../roadDirections";
import { haversineMi } from "../roads";

// About 5.8 miles, west to east.
const line: [number, number][] = [[-94, 32.5], [-93.95, 32.5], [-93.9, 32.5]];

describe("directions to a road (plan 120)", () => {
  it("stops a little way past the turn, from either end", () => {
    expect(haversineMi(line[0], pastTurn(line, 0))).toBeCloseTo(0.3, 2);
    expect(haversineMi(line[2], pastTurn(line, 1))).toBeCloseTo(0.3, 2);
  });

  it("stays near the start of a short road", () => {
    const short: [number, number][] = [[-94, 32.5], [-93.99, 32.5]];
    expect(haversineMi(short[0], pastTurn(short, 0))).toBeLessThan(0.13);
  });

  it("ends at the last point when asked for more road than there is", () => {
    expect(pointAlong(line, 99)).toEqual(line[2]);
  });

  it("drives the whole road with one stop, and Waze only gets onto it", () => {
    const [google, apple, waze] = roadLinks(line, 0, true).map((l) => new URL(l.href));
    expect(google.searchParams.get("destination")).toBe("32.50000,-93.90000");
    expect(google.searchParams.get("waypoints")!.split("|")).toHaveLength(1);
    expect(apple.searchParams.get("destination")).toBe("32.50000,-93.90000");
    expect(apple.searchParams.getAll("waypoint")).toHaveLength(1);
    expect(waze.searchParams.get("ll")!.startsWith("32.5,-93.99")).toBe(true);
    // From the other end, the far end is where the line starts.
    expect(new URL(roadLinks(line, 1, true)[0].href).searchParams.get("destination")).toBe("32.50000,-94.00000");
  });

  it("only gets onto the road when that's all you want", () => {
    for (const l of roadLinks(line, 0, false)) expect(l.href).not.toContain("waypoint");
  });
});
