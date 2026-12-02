import { describe, expect, it } from "vitest";
import type { LoadedRoad } from "../types";
import { describe as say, pushText, type AppNotification } from "../../supabase/functions/_shared/notificationText";
import { areaAndNeighbors, areaCenter, areaFor, isArea, isClose, meetStart, pickLine, shiftSunday, thisSunday, weekNumber } from "../sundayLine";

/** A road about `mi` miles long heading east from a point. */
function road(id: string, lon: number, lat: number, mi: number, overall: number, extra: Partial<LoadedRoad> = {}): LoadedRoad {
  const end: [number, number] = [lon + mi / 58.4, lat];
  return { id, name: id, near: "Town;Other", state: "Louisiana", category: "drivers", status: "candidate", excluded: [],
    length_m: mi * 1609.344, scores: { overall }, start: [lon, lat], end, line: "", coords: [[lon, lat], end], ...extra } as unknown as LoadedRoad;
}
// Two clusters of four roads about 35 miles apart in square 32_-94.
const roads = [0, 1, 2, 3].flatMap((i) => [road(`w${i}`, -93.9, 32.3 + i * 0.06, 8, 80 - i), road(`e${i}`, -93.25, 32.6 + i * 0.06, 8, 70 - i)]);

describe("this Sunday's line (12.0)", () => {
  it("is today on a Sunday, else the next one", () => {
    expect(thisSunday(new Date(2026, 10, 29, 23, 59))).toBe("2026-11-29");
    expect(thisSunday(new Date(2026, 10, 30))).toBe("2026-12-06");
    expect(thisSunday(new Date(2026, 11, 31))).toBe("2027-01-03");
    expect(weekNumber("2026-01-11")).toBe(1);
    expect(shiftSunday("2027-01-03", -7)).toBe("2026-12-27");
  });
  it("uses the road data's squares", () => {
    expect(areaFor([-93.75, 32.5])).toBe("32_-94");
    expect(areaCenter("32_-94")).toEqual([-93.5, 32.5]);
    expect(new Set(areaAndNeighbors("32_-94")).size).toBe(9);
  });
  it("knows an area, and when the map is zoomed in enough to mean one", () => {
    expect(["32_-94", "18_-156", "5_-9"].every(isArea)).toBe(true);
    expect([null, "", "32_-94x", "132_-94", "../x", "32,-94"].some(isArea)).toBe(false);
    expect(isClose([-94.5, 32, -93, 34])).toBe(true);
    expect(isClose([-125, 24.5, -66.9, 49.5])).toBe(false);
  });
  it("has reminder words, and a kind this copy doesn't know never breaks the list", () => {
    const n = (kind: string) => ({ kind, detail: {}, actor: null, group: null, title: null, road_id: null }) as unknown as AppNotification;
    expect(say(n("sunday_line"), String)).toEqual({ text: "This Sunday's line is up", href: "/sunday" });
    expect(pushText(n("sunday_line"), String).title).toBe("This Sunday's line is up");
    expect(say(n("from_the_future"), String).href).toBe("/notifications");
    expect(pushText(n("from_the_future"), String).body).toBeTruthy();
  });
  it("is the same for everyone, whatever order the roads load in", () => {
    const ids = (rs: LoadedRoad[]) => pickLine(rs, "32_-94", "2026-12-06")!.stops.map((s) => s.id);
    expect(ids([...roads].reverse())).toEqual(ids(roads));
  });
  it("keeps to roads near each other, and shows one place name", () => {
    const l = pickLine(roads, "32_-94", "2026-12-06")!;
    expect(new Set(l.stops.map((s) => s.id[0])).size).toBe(1);
    expect(l.place).toBe("Town, Louisiana");
  });
  it("leaves out gravel, flagged, and short roads, and says so when nothing is left", () => {
    expect(pickLine([road("w", -93.5, 32.5, 8, 99, { name: "Pass Road [CLOSED IN WINTER]" })], "32_-94", "2026-12-06")).toBeNull();
    const bad = [road("g", -93.5, 32.5, 8, 99, { category: "gravel" }), road("f", -93.5, 32.5, 8, 99, { status: "flagged" }), road("s", -93.5, 32.5, 1, 99)];
    expect(pickLine([...roads, ...bad], "32_-94", "2026-12-06")!.stops.some((s) => "gfs".includes(s.id))).toBe(false);
    expect(pickLine(bad, "32_-94", "2026-12-06")).toBeNull();
  });
  it("never repeats a road from the line people actually saw last week", () => {
    const many = Array.from({ length: 60 }, (_, i) => road(`m${i}`, -94 + ((i * 37) % 100) / 100, 32.1 + ((i * 53) % 80) / 100, 4 + (i % 7), 50 + ((i * 29) % 40)));
    for (const set of [roads, many]) for (let k = 1; k < 20; k++) {
      const s = shiftSunday("2026-11-29", 7 * k);
      const now = pickLine(set, "32_-94", s)!.stops.map((x) => x.id);
      const before = pickLine(set, "32_-94", shiftSunday(s, -7))!.stops.map((x) => x.id);
      expect(now.filter((id) => before.includes(id)), s).toEqual([]);
    }
  });
});

describe("a meet from the line (13.11)", () => {
  it("starts at 9 AM that Sunday, or a couple of hours out when that's too soon", () => {
    expect(meetStart("2026-12-06", new Date("2026-12-02T15:00:00")).getHours()).toBe(9);
    expect(meetStart("2026-12-06", new Date("2026-12-02T15:00:00")).getDate()).toBe(6);
    const late = meetStart("2026-12-06", new Date("2026-12-06T08:30:00"));
    expect([late.getDate(), late.getHours(), late.getMinutes()]).toEqual([6, 10, 0]);
  });
});
