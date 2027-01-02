import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import type { CitiesFile } from "../cityPages";
import { SITE_URL } from "../config";
import { listedRoads, nearbyRoads, roadCrumbs, roadMore, roadPageDescription, roadPageTitle } from "../roadPage";
import type { StatesFile } from "../statePages";
import type { Road } from "../types";

const read = <T,>(f: string) => JSON.parse(readFileSync(`public/data/us/${f}`, "utf8")) as T;
const top = read<{ roads: Road[] }>("top.json"), states = read<StatesFile>("states.json"), cities = read<CitiesFile>("cities.json");
const listed = listedRoads(top, states, cities);

const road = (o: Partial<Road> = {}) => ({
  id: "ffffffffffff", name: "Oak Road", ref: null, near: "Boone", state: "North Carolina", category: "drivers", length_m: 4184,
  scores: { overall: 94, twisty: 91 }, speed: { min: 35, max: 35, units: "mph", source: "estimated" }, start: [-81.67, 36.21], ...o,
}) as unknown as Road;

describe("what a road's page tells search engines", () => {
  it("has the state in its title", () => {
    expect(roadPageTitle(road())).toBe("Oak Road near Boone, North Carolina");
    expect(roadPageTitle(road({ near: null }))).toBe("Oak Road in North Carolina");
    expect(roadPageTitle(road({ near: "Heber, Arizona", state: "Arizona" }))).toBe("Oak Road near Heber, Arizona");
    expect(roadPageTitle(road({ near: null, state: null }))).toBe("Oak Road");
  });

  it("is described in a sentence, and says when the limit is a guess", () => {
    expect(roadPageDescription(road({ speed: { min: 30, max: 45, units: "mph", source: "posted" } as Road["speed"] }))).toContain("Speed limit 30 to 45 mph. See");
    expect(roadPageDescription(road())).toBe(
      "Oak Road is a 2.6 mile driving and motorcycle road near Boone, North Carolina, rated 94 out of 100 and 91 for twistiness. Speed limit 35 mph, estimated. See its map, curves, and directions.",
    );
    expect(roadPageDescription(road({ length_m: 13000, category: "gravel" }))).toContain("is an 8.1 mile gravel or dirt road near");
    expect(roadPageDescription(road({ length_m: 18000 }))).toContain("is an 11.2 mile");
    expect(roadPageDescription(road({ speed: { min: null, max: null } as Road["speed"] }))).not.toContain("limit");
  });
});

describe("the links at the bottom", () => {
  it("has a few good roads close by, closest first, and its city and state", () => {
    const more = roadMore(road(), listed, states, cities);
    expect(more.roads).toHaveLength(6);
    expect(new Set(more.roads.map((r) => r.title)).size).toBe(6);
    expect(more.state).toEqual({ name: "North Carolina", href: "/best-driving-roads/north-carolina" });
    expect(more.city?.href).toMatch(/^\/best-driving-roads\/[a-z-]+\/[a-z-]+$/);
    expect(JSON.stringify(roadCrumbs(road(), more))).toContain(`${SITE_URL}/best-driving-roads/north-carolina`);
  });

  it("never links a road to itself, or to one far away", () => {
    const o = listed[100];
    const near = nearbyRoads({ id: o.road.id, name: o.road.name, start: o.at }, listed);
    expect(near.map((r) => r.id)).not.toContain(o.road.id);
    expect(nearbyRoads(road({ start: [-40, 30] }), listed)).toEqual([]);
  });
});

it("the sitemap has every road the state and city pages and the home list show, once", () => {
  const urls = sitemap().map((p) => p.url);
  expect(new Set(urls).size).toBe(urls.length);
  const has = new Set(urls);
  for (const id of [...top.roads, ...Object.values(states.states).flatMap((s) => s.roads)].map((r) => r.id).concat(Object.keys(cities.roads))) {
    expect(has.has(`${SITE_URL}/road/${id}`)).toBe(true);
  }
  expect(urls.length).toBeLessThan(50_000);
  expect(sitemap().at(-1)?.lastModified).toBe(states.generated);
});
