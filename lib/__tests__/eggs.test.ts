import { describe, expect, it } from "vitest";
import { driftAngle, gloveboxFind, GLOVEBOX, pointAlong, runningLength, searchEgg } from "../eggs";

describe("searchEgg", () => {
  it("answers whole phrases, whatever the case and punctuation", () => {
    expect(searchEgg("Are we there yet?")?.say).toBe("Not yet. That's the point.");
    expect(searchEgg("  shortcut ")?.say).toMatch(/no shortcuts/);
    expect(searchEgg("the long way home")?.say).toBe("Always take it.");
    expect(searchEgg("Sunday")?.sunday).toBe(true);
  });
  it("leaves real searches alone", () => {
    expect(searchEgg("Sunday River")).toBeNull();
    expect(searchEgg("Long Way Road")).toBeNull();
    expect(searchEgg("asheville")).toBeNull();
    expect(searchEgg("")).toBeNull();
  });
});

describe("gloveboxFind", () => {
  it("never repeats the last find", () => {
    for (const last of GLOVEBOX) for (const r of [0, 0.5, 0.999]) expect(gloveboxFind(last, () => r)).not.toBe(last);
  });
});

describe("pointAlong", () => {
  // Due north, then due east, about 1.1 km each.
  const road: [number, number][] = [[-82, 35], [-82, 35.01], [-81.988, 35.01]];
  const run = runningLength(road);
  it("measures the road", () => {
    expect(run[1]).toBeGreaterThan(1100);
    expect(run[1]).toBeLessThan(1120);
  });
  it("faces the way the road goes", () => {
    expect(pointAlong(road, run, run[1] / 2).bearing).toBeCloseTo(0, 0);
    expect(pointAlong(road, run, run[1] + 100).bearing).toBeCloseTo(90, 0);
  });
  it("stays on the road at both ends", () => {
    expect(pointAlong(road, run, -50).at).toEqual(road[0]);
    expect(pointAlong(road, run, 1e9).at[0]).toBeCloseTo(road[2][0], 6);
  });
});

describe("driftAngle", () => {
  // About 300 m north, then about 300 m east: a right-hand corner.
  const road: [number, number][] = [[-93, 32], [-93, 32.0027], [-92.9968, 32.0027]];
  const run = runningLength(road);
  it("drifts right into a right-hand corner, up to 40 degrees", () => {
    expect(driftAngle(road, run, run[1])).toBeCloseTo(40, 0);
  });
  it("doesn't drift on a straight", () => {
    expect(driftAngle(road, run, run[1] / 2)).toBe(0);
  });
  it("drifts left into a left-hand corner", () => {
    const back = [...road].reverse();
    const r2 = runningLength(back);
    expect(driftAngle(back, r2, r2[1])).toBeCloseTo(-40, 0);
  });
});
