import { describe, expect, it, vi } from "vitest";
import { areaIn, cloudsFrom, cloudText, stormFrom } from "../skyForecast";
import { showSky, SKY_ART } from "../skyIcons";

const at = (s: string) => Date.parse(s);
describe("the forecasts", () => {
  it("reads NOAA's list from now on", () => {
    const list = [{ time_tag: "2027-01-01T00:00:00", kp: 7 }, { time_tag: "2027-01-03T03:00:00", kp: 5.33 }, { time_tag: "junk", kp: 5 }, { time_tag: "2027-01-03T06:00:00", kp: null }];
    expect(stormFrom(list, at("2027-01-03T04:00:00Z"))).toEqual([[at("2027-01-03T03:00:00Z"), 5.33], [at("2027-01-03T06:00:00Z"), 0]]);
    expect(stormFrom({ no: 1 }, 0)).toEqual([]);
  });
  it("reads the clouds and says them for the hours that matter", () => {
    const now = at("2027-01-03T18:00:00Z");
    const clouds = cloudsFrom({ properties: { skyCover: { values: [
      { validTime: "2027-01-03T06:00:00+00:00/PT6H", value: 100 }, { validTime: "2027-01-04T06:00:00+00:00/PT3H", value: 20 }, { validTime: "2027-01-04T09:00:00+00:00/P1DT1H", value: 95 }, { validTime: "2027-01-04T10:00:00+00:00/PT1H", value: null },
    ] } } }, now);
    expect(clouds).toHaveLength(2);
    expect(cloudText(clouds, at("2027-01-04T06:00:00Z"), at("2027-01-04T09:00:00Z"))).toBe("Mostly clear");
    expect(cloudText(clouds, at("2027-01-04T10:00:00Z"), at("2027-01-04T12:00:00Z"))).toBe("Cloudy");
    expect(cloudText([], 0, 1)).toBe("");
    expect(cloudsFrom({}, now)).toEqual([]);
  });
  it("only takes a whole-degree area in the US", () => {
    expect(areaIn("35,-94")).toEqual([35, -94]);
    for (const bad of [null, "35.12,-94", "35,94", "80,-94", "35,-94;36,-94"]) expect(areaIn(bad)).toBeNull();
  });
});

describe("the loading screen's picture", () => {
  const run = (now: string, saved: string | null, nights: Record<string, string>) => {
    const added: { innerHTML: string }[] = [];
    vi.useFakeTimers({ now: new Date(now) });
    vi.stubGlobal("location", { search: "" });
    vi.stubGlobal("localStorage", { getItem: () => saved });
    vi.stubGlobal("document", { createElement: () => ({}) });
    // From its text alone, as the page gets it.
    new Function("box", "nights", "art", `(${showSky})(box, nights, art)`)({ querySelector: () => null, appendChild: (e: { innerHTML: string }) => added.push(e) }, nights, SKY_ART);
    vi.unstubAllGlobals();
    vi.useRealTimers();
    return Object.entries(SKY_ART).find(([, a]) => added[0]?.innerHTML.includes(a))?.[0] ?? null;
  };
  const nights = { "2027-01-03": "meteor" };
  it("uses the country's list for the evening and the small hours after it", () => {
    expect(run("2027-01-03T20:00", null, nights)).toBe("meteor");
    expect(run("2027-01-04T03:00", null, nights)).toBe("meteor");
    expect(run("2027-01-04T09:00", null, nights)).toBeNull();
    expect(run("2027-01-04T20:00", null, nights)).toBeNull();
  });
  it("trusts what the app last worked out tonight, also when that was nothing", () => {
    expect(run("2027-01-03T20:00", "2027-01-03|aurora", nights)).toBe("aurora");
    expect(run("2027-01-03T20:00", "2027-01-03|", nights)).toBeNull();
    expect(run("2027-01-03T20:00", "2027-01-02|moon", nights)).toBe("meteor");
  });
});
