import { beforeEach, describe, expect, it, vi } from "vitest";
import { withChecks } from "../roadData";
import type { Road } from "../types";

const road = (id: string, over: Partial<Road> = {}) => ({
  id, line: "", category: "drivers", excluded: [],
  scores: { overall: 70, twisty: 80, pavement: 50, pavement_known: 0 }, pavement: { why: null },
  ...over,
}) as unknown as Road;

describe("squares kept in memory", () => {
  let data: typeof import("../roadData");
  let downloads: string[];
  let missing: string[];

  beforeEach(async () => {
    vi.resetModules();
    downloads = [];
    missing = [];
    vi.stubGlobal("fetch", async (url: string) => {
      downloads.push(url.replace(/.*\/(?=(cells|map)\/)/, ""));
      if (missing.some((m) => url.includes(m))) return new Response("", { status: 404 });
      return new Response(JSON.stringify({ roads: [road(url, { line: "_p~iF~ps|U_ulLnnqC" })], cells: {}, blocks: [] }));
    });
    data = await import("../roadData");
  });
  const times = (key: string) => downloads.filter((d) => d === `cells/${key}.json`).length;
  const mapTimes = (key: string) => downloads.filter((d) => d === `map/${key}.json`).length;

  it("keeps only the last few that aren't on the map", async () => {
    for (let i = 0; i < 12; i++) await data.loadCell(`0_${i}`);
    await data.loadCell("0_11");
    await data.loadCell("0_4");
    expect(times("0_11")).toBe(1);
    expect(times("0_4")).toBe(1);
    await data.loadCell("0_0");
    expect(times("0_0")).toBe(2);
  });

  it("keeps the map's own apart, until the map lets go", async () => {
    for (let i = 0; i < 48; i++) await data.loadMapCell(`1_${i}`);
    for (let i = 0; i < 20; i++) await data.loadCell(`0_${i}`);
    for (let i = 0; i < 48; i++) await data.loadMapCell(`1_${i}`);
    for (let i = 0; i < 48; i++) expect(mapTimes(`1_${i}`)).toBe(1);
    data.forgetCell("1_0");
    await data.loadMapCell("1_0");
    expect(mapTimes("1_0")).toBe(2);
    data.releaseMapCells();
    await data.loadMapCell("1_5");
    expect(mapTimes("1_5")).toBe(2);
  });

  it("gives the map light roads with their whole line", async () => {
    const [r] = await data.loadMapCell("40_-81");
    expect(r).toMatchObject({ light: true, whole: true, cell: "40_-81", line: "" });
    expect(r.coords).toHaveLength(2);
    const [o] = await data.loadMapCell(data.otherKey("40_-81"));
    expect(o.cell).toBe("40_-81");
    expect(times("40_-81")).toBe(0);
  });

  it("shares the map's square with this Sunday's line, which gets each road's line back", async () => {
    const { stopFor } = await import("../dayRoute");
    await data.loadMapCell("40_-81");
    const [r] = await data.loadLightCell("40_-81");
    expect(mapTimes("40_-81")).toBe(1);
    expect(times("40_-81")).toBe(0);
    expect(stopFor(r).line).toBe("_p~iF~ps|U_ulLnnqC");
  });

  it("falls back to the full square (older data, or a road kept offline), but not for the left-out roads", async () => {
    missing = ["map/"];
    const [r] = await data.loadMapCell("2_2");
    expect(r.light).toBeUndefined();
    expect(times("2_2")).toBe(1);
    await expect(data.loadMapCell(data.otherKey("2_2"))).rejects.toThrow();
    missing = [];
    await data.loadMapCell(data.otherKey("2_2"));
    expect(mapTimes("2_2-other")).toBe(2);
  });
});

describe("withChecks", () => {
  const weights = { overall: 1, twisty: 0.4, speed: 0.3, pavement: 0.15, combine: "geometric" };

  it("changes nothing more the second time (the map applies them to roads that may have them already)", () => {
    for (const kinds of [["rough"], ["paved"], ["private"], ["gravel", "rough"], ["paved", "closed"]] as const) {
      for (const category of ["drivers", "unsure", "other"] as const) {
        for (const pavement_known of [0, 1]) {
          const r = road("a", { category, excluded: ["surface unclear (needs a check)"], scores: { overall: 73, twisty: 80, pavement: 44, pavement_known } as Road["scores"] });
          const once = withChecks(r, [...kinds], weights);
          expect(withChecks(once, [...kinds], weights)).toEqual(once);
        }
      }
    }
  });
});
