import { describe, expect, it } from "vitest";
import { leadAt, restingStop } from "../sheetMotion";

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

// Plan 85: the room for the clock and camera opens as the sheet nears the top, never in one step.
describe("leadAt", () => {
  it("is all there at the top, and gone well before half", () => {
    expect(leadAt(0, 59)).toBe(59);
    expect(leadAt(400, 59)).toBe(0);
  });
  it("never moves the page backwards or by a jump", () => {
    for (let top = 300; top > 0; top--) {
      const step = top + leadAt(top, 59) - (top - 1 + leadAt(top - 1, 59));
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThanOrEqual(1.0001);
    }
  });
  it("does nothing on phones without one", () => expect(leadAt(10, 0)).toBe(0));
});
