import { describe, expect, it } from "vitest";
import { agoWords, chatBreak, chatDay, clockTime, minutesAgo, statsDay, sundayLabel, timeAgo } from "../time";

const NOW = Date.parse("2026-12-03T18:00:00Z");
const before = (sec: number) => new Date(NOW - sec * 1000).toISOString();

describe("timeAgo", () => {
  it("counts down from seconds to days", () => {
    expect(timeAgo(before(30), NOW)).toBe("now");
    expect(timeAgo(before(5 * 60), NOW)).toBe("5m");
    expect(timeAgo(before(3 * 3600 + 59), NOW)).toBe("3h");
    expect(timeAgo(before(2 * 86400), NOW)).toBe("2d");
  });
  it("shows a date after a week", () => {
    const iso = before(8 * 86400);
    expect(timeAgo(iso, NOW)).toBe(new Date(iso).toLocaleDateString());
  });
});

describe("agoWords", () => {
  it("reads as words", () => {
    expect(agoWords(before(10), NOW)).toBe("just now");
    expect(agoWords(before(5 * 60), NOW)).toBe("5m ago");
    expect(agoWords(before(8 * 86400), NOW)).toMatch(/^on /);
  });
});

describe("minutesAgo", () => {
  it("rounds to minutes, then hours", () => {
    expect(minutesAgo(before(20), NOW)).toBe("just now");
    expect(minutesAgo(before(12 * 60), NOW)).toBe("12 min ago");
    expect(minutesAgo(before(150 * 60), NOW)).toBe("3 hr ago");
  });
  it("never goes negative for a clock that runs ahead", () => {
    expect(minutesAgo(new Date(NOW + 5 * 60000).toISOString(), NOW)).toBe("just now");
  });
});

describe("sundayLabel", () => {
  it("names the day", () => {
    expect(sundayLabel("2026-12-06")).toBe("Sunday, Dec 6");
  });
});

describe("statsDay", () => {
  it("uses Central time", () => {
    expect(statsDay(new Date("2026-12-04T03:00:00Z"))).toBe("2026-12-03");
    expect(statsDay(new Date("2026-12-04T07:00:00Z"))).toBe("2026-12-04");
  });
});

describe("chat times", () => {
  const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);
  const now = at(2026, 12, 23, 9, 0);
  it("puts a time over the first message and after an hour's quiet", () => {
    expect(chatBreak(undefined, at(2026, 12, 23).toISOString())).toBe(true);
    expect(chatBreak(at(2026, 12, 23, 8, 0).toISOString(), at(2026, 12, 23, 8, 59).toISOString())).toBe(false);
    expect(chatBreak(at(2026, 12, 23, 8, 0).toISOString(), at(2026, 12, 23, 9, 0).toISOString())).toBe(true);
    expect(chatBreak(at(2026, 12, 22, 23, 50).toISOString(), at(2026, 12, 23, 0, 10).toISOString())).toBe(false);
  });
  it("names the day by the calendar, not by 24 hours", () => {
    expect(chatDay(at(2026, 12, 23, 0, 5).toISOString(), now)).toBe("Today");
    expect(chatDay(at(2026, 12, 22, 23, 55).toISOString(), now)).toBe("Yesterday");
    expect(chatDay(at(2026, 12, 17).toISOString(), now)).toBe("Thursday");
    expect(chatDay(at(2026, 12, 16).toISOString(), now)).toBe("Wed, Dec 16");
    expect(chatDay(at(2025, 12, 23).toISOString(), now)).toBe("Dec 23, 2025");
  });
  it("shows the time of day", () => expect(clockTime(at(2026, 12, 23, 15, 5).toISOString())).toMatch(/^3:05\sPM$/));
});
