import { describe, expect, it } from "vitest";
import { restingStop } from "../sheetMotion";

// Plan 27: where the phone sheet comes to rest after a drag. 800px screen: half is 360.
describe("restingStop", () => {
  it("rests at the nearest stop after a slow drag", () => {
    expect(restingStop(40, 800, 0, true)).toBe("closed");
    expect(restingStop(500, 800, 0, true)).toBe("half");
    expect(restingStop(700, 800, 0, true)).toBe("full");
  });
  it("goes one stop up after a flick up", () => {
    expect(restingStop(100, 800, -1, true)).toBe("half");
    expect(restingStop(400, 800, -1, true)).toBe("full");
  });
  it("goes one stop down after a flick down", () => {
    expect(restingStop(700, 800, 1, true)).toBe("half");
    expect(restingStop(330, 800, 1, true)).toBe("closed");
  });
  it("pages tuck down to the handle instead of closing", () => {
    expect(restingStop(330, 800, 1, false)).toBe("peek");
    expect(restingStop(20, 800, 0, false)).toBe("peek");
  });
});
