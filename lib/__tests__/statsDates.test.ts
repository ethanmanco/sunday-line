import { describe, expect, it } from "vitest";
import { addDays, bucketLabel, hourLabel, shortDay } from "../statsDates";

describe("stats dates", () => {
  it("labels days, hours, weeks and months", () => {
    expect(shortDay("2026-11-24")).toBe("Nov 24");
    expect(shortDay("2026-11-24", true)).toBe("Nov 24, 2026");
    expect(hourLabel("2026-11-24T15:00")).toBe("Nov 24, 3 PM");
    expect(hourLabel("2026-11-24T00:00")).toBe("Nov 24, 12 AM");
    expect(bucketLabel("2026-11-23", "week")).toBe("the week of Nov 23");
    expect(bucketLabel("2026-11-01", "month")).toBe("Nov 2026");
    expect(bucketLabel("2026-11-24", "day")).toBe("Nov 24");
  });
  it("adds days across months, years and the DST change", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-11-02", -1)).toBe("2026-11-01");
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
  });
});
