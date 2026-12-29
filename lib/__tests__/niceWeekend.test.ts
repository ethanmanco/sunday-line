import { describe, expect, it } from "vitest";
import { daysLeft, hadNice, halfAreaIn, niceDays, niceText, pastWeekends, placeTime, weekendOf, type NiceWeekend } from "../niceWeekend";

const tz = "America/Chicago";
const at = (s: string) => Date.parse(s);
const friday = at("2027-03-12T16:00:00Z"); // 10 AM in Shreveport

/** A forecast that's nice on both days unless changed: Celsius and km/h, as the Weather Service sends it. */
const grid = (o: { heat?: [number, number]; rain?: [number, number]; sky?: number; wind?: number } = {}) => {
  const days = ["2027-03-13", "2027-03-14"], each = (v: (i: number) => number, long: string, from: string) => ({ values: days.map((d, i) => ({ validTime: `${d}T${from}:00:00+00:00/${long}`, value: v(i) })) });
  return { properties: {
    maxTemperature: each((i) => (o.heat ?? [21, 22])[i], "PT13H", "13"), probabilityOfPrecipitation: each((i) => (o.rain ?? [0, 10])[i], "P1D", "06"),
    skyCover: each(() => o.sky ?? 20, "P1D", "06"), windSpeed: each(() => o.wind ?? 12, "P1D", "06"),
  } };
};

describe("a good weekend for a drive", () => {
  it("looks at the coming Saturday and Sunday from Thursday on, on the place's clock", () => {
    expect(weekendOf(friday, tz)).toEqual(["2027-03-13", "2027-03-14"]);
    expect(weekendOf(at("2027-03-10T18:00:00Z"), tz)).toBeNull();
    // Late Wednesday in California is Thursday in New York.
    expect(weekendOf(at("2027-03-11T05:30:00Z"), "America/Los_Angeles")).toBeNull();
    expect(weekendOf(at("2027-03-11T05:30:00Z"), "America/New_York")).toEqual(["2027-03-13", "2027-03-14"]);
    expect(weekendOf(at("2027-03-14T18:00:00Z"), tz)).toEqual(["2027-03-13", "2027-03-14"]);
    // The clocks change that Sunday, and midnight is hour 0.
    expect(placeTime(at("2027-03-14T18:00:00Z"), tz)).toEqual({ date: "2027-03-14", weekday: 0, hour: 13 });
    expect(placeTime(at("2027-03-13T06:00:00Z"), tz).hour).toBe(0);
  });
  it("takes dry, mild, clear days without much wind", () => {
    expect(niceDays(grid(), tz, friday)).toEqual([{ date: "2027-03-13", high: 70, rain: 0, cloud: 20 }, { date: "2027-03-14", high: 72, rain: 10, cloud: 20 }]);
    expect(niceDays(grid({ rain: [0, 40] }), tz, friday).map((d) => d.date)).toEqual(["2027-03-13"]);
    expect(niceDays(grid({ heat: [12, 32] }), tz, friday)).toEqual([]);
    expect(niceDays(grid({ sky: 80 }), tz, friday)).toEqual([]);
    expect(niceDays(grid({ wind: 35 }), tz, friday)).toEqual([]);
  });
  it("promises nothing on half a forecast", () => {
    const g = grid();
    expect(niceDays({ properties: { ...g.properties, skyCover: undefined } }, tz, friday)).toEqual([]);
    g.properties.windSpeed.values = [{ validTime: "2027-03-13T14:00:00+00:00/PT2H", value: 5 }];
    expect(niceDays(g, tz, friday)).toEqual([]);
    for (const bad of [null, {}, "x"]) expect(niceDays(bad ?? {}, tz, friday)).toEqual([]);
  });
  it("knows if the last two weekends had one", () => {
    expect(pastWeekends(friday, tz)).toEqual({ from: "2027-02-27", to: "2027-03-07" });
    const rows = (sat: [number, number]) => ({ data: [["2027-02-27", 45, 0], ["2027-02-28", 66, 0.3], ["2027-03-03", 70, 0], ["2027-03-06", ...sat], ["2027-03-07", 50, 0]] });
    expect(hadNice(rows([55, 0]))).toBe(false); // the nice one was a Wednesday
    expect(hadNice(rows([68, 0]))).toBe(true);
    expect(hadNice({ data: [["2027-03-06", -999, -999], ["2027-03-07", -999, -999]] })).toBeNull();
    for (const bad of [null, {}, { error: "no data" }]) expect(hadNice(bad)).toBeNull();
  });
  it("says which day, and stops in the afternoon", () => {
    const both: NiceWeekend = { tz, days: niceDays(grid(), tz, friday) }, one = { tz, days: both.days.slice(0, 1) };
    const say = (w: NiceWeekend, s: string) => { const left = daysLeft(w, at(s)); return left.length ? niceText(w, left, at(s)) : null; };
    expect(say(both, "2027-03-12T16:00:00Z")).toBe("Great weekend for a drive");
    expect(say(one, "2027-03-11T16:00:00Z")).toBe("Saturday looks great for a drive");
    expect(say(one, "2027-03-12T16:00:00Z")).toBe("Tomorrow looks great for a drive");
    expect(say(one, "2027-03-13T16:00:00Z")).toBe("Great day for a drive");
    expect(say(one, "2027-03-13T22:00:00Z")).toBeNull();
    expect(say(both, "2027-03-13T22:00:00Z")).toBe("Tomorrow looks great for a drive");
  });
  it("only takes a half-degree area in the US", () => {
    expect(halfAreaIn("35.5,-94")).toEqual([35.5, -94]);
    for (const bad of [null, "35.2,-94", "35.51,-94", "35,94", "80,-94", "35,-94&x=1"]) expect(halfAreaIn(bad)).toBeNull();
  });
});
