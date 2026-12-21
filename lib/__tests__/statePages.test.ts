import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { listText, MIN_STATE_ROADS, stateBySlug, stateDescription, statePages, stateSlug, type StatesFile } from "../statePages";
import type { Road } from "../types";

const road = (id: string, name: string, overall: number) =>
  ({ id, name, near: "Town", state: "X", scores: { overall, twisty: 50 } }) as unknown as Road;

const file: StatesFile = {
  generated: "2026-12-06",
  states: {
    Tennessee: { drivers: 7207, roads: [road("a", "Cherohala Skyway", 91), road("b", "Fish House Way", 87)] },
    "New Mexico": { drivers: 785, roads: [road("c", "NM-4", 80)] },
    "District of Columbia": { drivers: 1, roads: [road("d", "Rock Creek", 40)] },
  },
};

describe("state pages", () => {
  it("makes plain addresses", () => {
    expect(stateSlug("New Mexico")).toBe("new-mexico");
    expect(stateSlug("Tennessee")).toBe("tennessee");
    expect(stateSlug("  Hawaiʻi ")).toBe("hawai-i");
  });

  it("lists states with enough roads, A to Z", () => {
    expect(statePages(file).map((s) => s.slug)).toEqual(["new-mexico", "tennessee"]);
    expect(stateBySlug(file, "district-of-columbia")).toBeNull();
    expect(stateBySlug(file, "tennessee")?.name).toBe("Tennessee");
    expect(stateBySlug(file, "nowhere")).toBeNull();
  });

  it("describes the page with the best roads", () => {
    const d = stateDescription(stateBySlug(file, "tennessee")!);
    expect(d).toBe(
      "The 2 best of 7,207 rated driving and motorcycle roads in Tennessee, led by Cherohala Skyway and Fish House Way. Scores, length, and speed limits for each.",
    );
    expect(d).not.toMatch(/—/);
  });

  it("joins names in plain English", () => {
    expect(listText(["a"])).toBe("a");
    expect(listText(["a", "b"])).toBe("a and b");
    expect(listText(["a", "b", "c"])).toBe("a, b, and c");
  });

  it("the published file has a page for every state with roads, each with its top roads", () => {
    const real = JSON.parse(readFileSync(path.join(process.cwd(), "public", "data", "us", "states.json"), "utf8")) as StatesFile;
    const pages = statePages(real);
    expect(pages.length).toBeGreaterThanOrEqual(45);
    expect(new Set(pages.map((p) => p.slug)).size).toBe(pages.length);
    for (const p of pages) {
      expect(p.slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(p.drivers).toBeGreaterThanOrEqual(MIN_STATE_ROADS);
      expect(p.roads.length).toBeLessThanOrEqual(25);
      const overall = p.roads.map((r) => r.scores.overall);
      expect(overall).toEqual([...overall].sort((a, b) => b - a));
      for (const r of p.roads) expect(r.category).toBe("drivers");
    }
  });
});
