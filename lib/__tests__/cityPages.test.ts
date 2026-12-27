import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cityMap, MAP_SIZE, MARK, spread } from "../cityMap";
import { awayText, citiesInState, citiesNearby, cityBySlug, cityDescription, cityIntro, cityPages, cityPath, citySlug, cityTitle, type CitiesFile } from "../cityPages";
import { mapLink, readStart } from "../startAt";
import { stateSlug } from "../statePages";

const road = (id: string, name: string, overall: number) =>
  ({ id, name, ref: null, near: "Town", state: "North Carolina", length_m: 5000, line: "_p~iF~ps|U_ulLnnqC_mqNvxq`@", speed: { min: 35, max: 35, units: "mph", source: "posted" }, scores: { overall, twisty: 80 } });
const city = (name: string, st: string, state: string, lng: number, lat: number, extra = {}) =>
  ({ name, st, state, lng, lat, miles: 50, drivers: 1166, towns: [], known: [], roads: [["a", 34, "northwest"], ["b", 0, "west"]], ...extra });
const file = {
  generated: "2026-12-21",
  cities: [
    city("Asheville", "NC", "North Carolina", -82.55, 35.57, { known: [["c", 48, "west", "Tail of the Dragon"]] }),
    city("Boone", "NC", "North Carolina", -81.67, 36.21),
    city("Coeur d'Alene", "ID", "Idaho", -116.79, 47.69),
  ],
  roads: { a: road("a", "Mount Sterling Road (SR 32)", 92), b: road("b", "Town Mountain Road", 60), c: { ...road("c", "Calderwood Highway (US 129)", 82), ref: "US 129" } },
} as unknown as CitiesFile;

describe("city pages", () => {
  it("makes plain addresses", () => {
    expect(citySlug("Coeur d'Alene")).toBe("coeur-dalene");
    expect(citySlug("St. Louis")).toBe("st-louis");
    expect(cityPath(cityPages(file)[0])).toBe("/best-driving-roads/north-carolina/asheville");
    expect(cityBySlug(file, "north-carolina", "asheville")?.label).toBe("Asheville, NC");
    expect(cityBySlug(file, "tennessee", "asheville")).toBeNull();
  });

  it("links a state's cities and the ones nearby", () => {
    expect(citiesInState(file, "North Carolina").map((c) => c.name)).toEqual(["Asheville", "Boone"]);
    expect(citiesNearby(file, cityPages(file)[0]).map((c) => c.name)).toEqual(["Boone"]);
  });

  it("says what's there in plain words", () => {
    const c = cityPages(file)[0];
    expect(cityTitle(c)).toBe("Best driving and motorcycle roads near Asheville, NC");
    expect(cityDescription(c)).toBe("The 2 best of 1,166 rated driving and motorcycle roads within 50 miles of Asheville, NC, led by Mount Sterling Road (SR 32) and Town Mountain Road. How far, how twisty, and speed limits.");
    const intro = cityIntro(c);
    expect(intro[1]).toBe("The best is Mount Sterling Road (SR 32), 34 miles northwest. The closest is Town Mountain Road, in town.");
    expect(intro[2]).toMatch(/^There isn't much twisty road around Asheville/);
    expect(intro.join(" ")).not.toMatch(/—/);
    expect(awayText(c.known[0])).toBe("48 miles west");
    expect(c.known[0].title).toBe("Tail of the Dragon (US 129)");
  });
});

describe("the small map", () => {
  it("keeps marks apart, off the city's dot, and on the map", () => {
    const pile = Array.from({ length: 20 }, (_, i): [number, number] => [180 + (i % 3), 182 + (i % 2)]);
    const at = spread(pile, 40);
    for (const [i, a] of at.entries()) {
      const onName = Math.abs(a[0] - 180) < 39 + MARK && a[1] > 181 && a[1] < 202 + MARK;
      expect(onName, a.join()).toBe(false);
      expect(Math.min(a[0], a[1])).toBeGreaterThan(MARK);
      expect(Math.max(a[0], a[1])).toBeLessThan(MAP_SIZE - MARK);
      expect(Math.hypot(a[0] - 180, a[1] - 180)).toBeGreaterThan(MARK + 4);
      for (const b of at.slice(i + 1)) expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(MARK * 2 - 0.5);
    }
  });

  it("puts north up and east to the right", () => {
    const c = { ...cityPages(file)[1], towns: [["North", -81.67, 36.6], ["East", -81.2, 36.21]] as [string, number, number][], roads: [] };
    const [n, e] = cityMap(c).towns;
    expect(n.at[1]).toBeLessThan(MAP_SIZE / 2 - 50);
    expect(e.at[0]).toBeGreaterThan(MAP_SIZE / 2 + 50);
  });
});

describe("opening the map at a city", () => {
  it("reads back what the button writes", () => {
    expect(readStart(mapLink({ lng: -116.79, lat: 47.6928, name: "Coeur d'Alene" }).slice(1))).toEqual({ point: [-116.79, 47.6928], name: "Coeur d'Alene" });
  });

  it("ignores anything else", () => {
    for (const bad of ["", "#near=", "#near=1,2,Town", "#near=-82.5,35.5,", "#near=-82.5,35.5,<b>x</b>", "#near=-82.5,35.5,Call%20555-1234", "#near=-82.5,35.5,%E0%A4%A", "#near=-82.5,95,Town"]) {
      expect(readStart(bad), bad).toBeNull();
    }
  });
});

// The published file, when it's here.
const real = path.join(process.cwd(), "public", "data", "us", "cities.json");
describe.skipIf(!existsSync(real))("cities.json", () => {
  const data = existsSync(real) ? (JSON.parse(readFileSync(real, "utf8")) as CitiesFile) : file;
  const pages = cityPages(data);

  it("gives every city its own address and a full list", () => {
    expect(new Set(pages.map(cityPath)).size).toBe(pages.length);
    for (const c of pages) {
      expect(c.slug, c.name).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(stateSlug(c.state)).toBeTruthy();
      expect(c.roads.length, c.label).toBeGreaterThanOrEqual(15);
      expect([...c.roads, ...c.known].every((r) => r.road && r.miles <= c.miles), c.label).toBe(true);
      expect(readStart(mapLink(c).slice(1)), c.label).not.toBeNull();
    }
  });
});
