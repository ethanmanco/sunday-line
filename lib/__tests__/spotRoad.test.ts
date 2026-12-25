import { beforeEach, describe, expect, it, vi } from "vitest";
import { findSpotRoadLight } from "../spotRoad";
import type { Spot } from "../spots";

// One road, about 2.5 miles, in its small square and its full one.
const LINE = "_seeEnchzP_seK?";
const road = { id: "aaaaaaaaaaaa", name: "Test Road", category: "drivers", excluded: [], line: LINE, bbox: [-93.7, 32.1, -93.6, 32.4], scores: { overall: 70 } };
const asked: string[] = [];
vi.stubGlobal("fetch", async (url: string) => {
  const path = /(cells|map|index)[/.].*$/.exec(url)![0];
  asked.push(path);
  return { ok: true, json: async () => (path === "index.json" ? { cells: { "32_-94": 1 } } : { roads: path.includes("-other") ? [] : [road] }) };
});
beforeEach(() => void (asked.length = 0));
const spot = (o: Partial<Spot>) => ({ id: "s", kind: "road", line: LINE, road_id: road.id, start_frac: 0, end_frac: 1, ...o }) as Spot;

describe("findSpotRoadLight", () => {
  it("reads only the small square for a whole road", async () => {
    const r = await findSpotRoadLight(spot({}));
    expect(r).toMatchObject({ id: road.id, light: true, cell: "32_-94" });
    expect(asked.some((p) => p.startsWith("cells/"))).toBe(false);
  });
  it("reads the full one for part of a road, which has its own score", async () => {
    const r = await findSpotRoadLight(spot({ start_frac: 0.2, end_frac: 0.6 }));
    expect(r?.id).toBe(road.id);
    expect(r?.light).toBeFalsy();
    expect(asked).toContain("cells/32_-94.json");
  });
});
