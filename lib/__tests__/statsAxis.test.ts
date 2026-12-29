import { describe, expect, it } from "vitest";
import { axisTicks, bucketTitle, isWeekend, niceAxis } from "../statsAxis";
import { addDays } from "../statsDates";

const run = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));

describe("stats chart axis", () => {
  it("goes up in round whole numbers and always covers the top", () => {
    expect(niceAxis(0, 5)).toEqual([0, 1]);
    expect(niceAxis(3, 5)).toEqual([0, 1, 2, 3]);
    expect(niceAxis(103, 5)).toEqual([0, 25, 50, 75, 100, 125]);
    for (const max of [1, 7, 12, 99, 480, 1234, 98765]) {
      const t = niceAxis(max, 5);
      expect(t.at(-1)).toBeGreaterThanOrEqual(max);
      expect(t.length).toBeLessThanOrEqual(6);
      expect(t.every(Number.isInteger)).toBe(true);
    }
  });
  it("labels as many days as fit, today always one of them", () => {
    const days = run("2026-11-24", 30);
    const phone = axisTicks(days, "day", 11);
    expect(phone.at(-1)).toEqual({ i: 29, label: "Dec 23" });
    expect(phone.map((t) => t.label)).toEqual(["Nov 25", "Dec 2", "Dec 9", "Dec 16", "Dec 23"]);
    expect(axisTicks(days, "day", 45)).toHaveLength(15);
    expect(axisTicks(run("2026-12-17", 7), "day", 180).at(-1)!.label).toBe("Wed, Dec 23");
  });
  it("labels hours, and dates at midnight over several days", () => {
    const hours = (n: number) => run("2026-12-20", n).flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, "0")}:00`));
    expect(axisTicks(hours(1), "hour", 14).map((t) => t.label)).toEqual(["12 AM", "6 AM", "12 PM", "6 PM"]);
    expect(axisTicks(hours(2), "hour", 5).map((t) => t.label)).toEqual(["Dec 20", "12 PM", "Dec 21", "12 PM"]);
    expect(axisTicks(hours(7), "hour", 2).map((t) => t.label)).toEqual(["Dec 20", "Dec 22", "Dec 24", "Dec 26"]);
  });
  it("names a bucket in full", () => {
    expect(bucketTitle("2026-12-22", "day")).toBe("Tue, Dec 22");
    expect(bucketTitle("2026-12-14", "week")).toBe("Dec 14 to Dec 20");
    expect(bucketTitle("2026-12-01", "month")).toBe("December 2026");
    expect(bucketTitle("2026-12-22T23:00", "hour")).toBe("Dec 22, 11 PM to 12 AM");
    expect([isWeekend("2026-12-19"), isWeekend("2026-12-21")]).toEqual([true, false]);
  });
});
