import { describe, expect, it } from "vitest";
import { MAX_DRIFT, planDrive } from "../driftCar";

type LL = [number, number];
// Due north then due east, about 3 km each: a right-hand corner.
const right: LL[] = [[-82, 35], [-82, 35.027], [-81.967, 35.027]];
const left = [...right].reverse();
const straight: LL[] = [[-82, 35], [-82, 35.05]];
/** The drive before the handbrake stop at the end. */
const before = (coords: LL[], zoom = 13) => planDrive(coords, zoom).frames.filter((f) => f.done < 0.7);

describe("planDrive", () => {
  it("starts and ends on the road", () => {
    const { frames, line } = planDrive(right, 13);
    expect(frames[0].at[0]).toBeCloseTo(-82, 6);
    expect(frames[0].at[1]).toBeCloseTo(35, 6);
    expect(frames[0].done).toBe(0);
    expect(frames[frames.length - 1].done).toBe(1);
    expect(line[line.length - 1][0]).toBeCloseTo(-81.967, 6);
  });
  it("hangs its tail out the right way in a corner", () => {
    const r = before(right).map((f) => f.drift);
    const l = before(left).map((f) => f.drift);
    expect(Math.max(...r)).toBeGreaterThan(45);
    expect(Math.min(...l)).toBeLessThan(-45);
    expect(Math.max(...r)).toBeLessThan(MAX_DRIFT * 1.2);
  });
  it("doesn't slide on a straight, then stops sideways", () => {
    expect(Math.max(...before(straight).map((f) => Math.abs(f.drift)))).toBeLessThan(1);
    const { frames } = planDrive(straight, 13);
    expect(Math.abs(frames[frames.length - 1].drift)).toBeGreaterThan(80);
    expect(frames[frames.length - 1].slide).toBe(0);
  });
  it("takes 5.1 seconds at most, however long the road", () => {
    expect(planDrive(right, 17).frames.length).toBeLessThanOrEqual(5.1 * 60 + 2);
    expect(planDrive(right, 5).frames.length).toBeLessThan(3 * 60);
  });
  it("copes with a road that has no length", () => {
    for (const f of planDrive([[-82, 35], [-82, 35]], 14).frames) expect(f.at.every(Number.isFinite) && Number.isFinite(f.facing)).toBe(true);
  });
});
