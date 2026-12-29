import { describe, expect, it } from "vitest";
import { holidayOn } from "../holiday";
import { HAT_ART, showSky, SKY_ART } from "../skyIcons";

const on = (y: number, m: number, d: number, h = 12) => holidayOn(new Date(y, m - 1, d, h).getTime())?.title ?? null;

describe("the holiday drive (plan 158)", () => {
  it("goes to family up to Christmas night, then home until January 2", () => {
    expect(on(2026, 12, 22, 23)).toBeNull();
    expect(on(2026, 12, 23, 0)).toBe("Seeing family?");
    expect(on(2026, 12, 25, 23)).toBe("Seeing family?");
    expect(on(2026, 12, 26, 0)).toBe("Heading home?");
    expect(on(2027, 1, 2, 23)).toBe("Heading home?");
    expect(on(2027, 1, 3, 0)).toBeNull();
    expect(on(2027, 7, 4)).toBeNull();
  });
  it("sends the loading screen a hat it can draw by itself", () => {
    expect(Object.keys(SKY_ART)).not.toContain("hat");
    expect(HAT_ART).toMatch(/^<path/);
    expect(showSky.toString()).toContain("hat");
  });
});
