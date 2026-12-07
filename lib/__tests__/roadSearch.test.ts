import { afterEach, describe, expect, it, vi } from "vitest";
import places from "../../public/data/places.json";
import { searchNicknames, searchRoads, statesForView, viewCenter } from "../roadSearch";
import type { Bounds } from "../roads";

const states = places.states as [string, string, number, number, number, number][];
const around = (x: number, y: number, span: number): Bounds => [x - span / 2, y - span * 0.75, x + span / 2, y + span * 0.75];

describe("road search", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("searches every state in view, the ones at the middle first", () => {
    const view = around(-83.92, 35.47, 8);
    const got = statesForView(states, view, viewCenter(view));
    expect(new Set(got.slice(0, 2))).toEqual(new Set(["TN", "NC"]));
    expect(got).toEqual(expect.arrayContaining(["GA", "VA", "KY", "SC"]));
    expect(got.length).toBeGreaterThan(8);
    expect(new Set(got).size).toBe(got.length);
  });

  it("covers the whole country when the whole country is in view", () => {
    const view: Bounds = [-125, 24.5, -66.9, 49.5];
    expect(statesForView(states, view, viewCenter(view)).length).toBeGreaterThan(45);
  });

  it("without a view, starts with the states at the point", () => {
    expect(statesForView(states, null, [-93.75, 32.5]).slice(0, 2).sort()).toEqual(["LA", "TX"]);
  });

  it("zoomed in on one place, still lists every state, the one in view first and then nearest out", () => {
    const view = around(-84.2, 35.35, 0.2);
    const got = statesForView(states, view, viewCenter(view));
    expect(got[0]).toBe("TN");
    expect(got.slice(1, 3)).toEqual(expect.arrayContaining(["NC"]));
    expect(new Set(got).size).toBe(states.length);
    expect(got.indexOf("GA")).toBeLessThan(got.indexOf("CA"));
  });

  it("looks farther out only until it has enough, and stops when told", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      const st = /names-(\w\w)/.exec(url)![1];
      asked.push(st);
      const roads = ["F2", "F6"].includes(st) ? [["id" + st, "Cherohala Skyway", "Tellico", -84, 35, 70, "35_-85"]] : [];
      return { ok: true, json: async () => ({ roads }) };
    });
    const list = ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9"];
    const seen: [number, boolean][] = [];
    await searchRoads("cherohala", list, [-84, 35], 2, (h, more) => (seen.push([h.length, more]), true));
    expect(seen).toEqual([[1, true], [2, false]]);
    expect(asked).toEqual(list.slice(0, 8));
    asked.length = 0;
    await searchRoads("cherohala", ["G1", "G2", "G3", "G4", "G5"], [-84, 35], 2, () => false);
    expect(asked).toEqual(["G1", "G2", "G3", "G4"]);
  });

  it("finds famous roads by nickname, from anywhere, by route number and place", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      const st = /names-(\w\w)/.exec(url)![1];
      asked.push(st);
      const roads: Record<string, unknown[][]> = {
        TN: [
          ["far", "Calderwood Highway (US 129)", "Maryville", -83.995, 35.749, 41, "c1"],
          ["dragon", "Calderwood Highway (US 129)", "Calderwood", -83.99, 35.54, 54, "c2"],
          ["other", "Parson Branch Road (US 1290)", "Calderwood", -83.996, 35.542, 60, "c2"],
        ],
        TX: [
          ["wrong", "Ranch to Market Road 3237 (RM 3237)", "Wimberley", -98.196, 29.935, 49, "c3"],
          ["backbone", "Ranch Road 32 (RM 32)", "Wimberley", -98.19, 29.93, 65, "c3"],
        ],
      };
      return { ok: true, json: async () => ({ roads: roads[st] ?? [] }) };
    });
    const [hit] = await searchNicknames("tail of the drag", null);
    expect(hit).toMatchObject({ id: "dragon", name: "Tail of the Dragon", also: "Calderwood Highway (US 129)", state: "TN", cell: "c2" });
    expect((await searchNicknames("devils backbone", null)).map((h) => h.id)).toEqual(["backbone"]);
    expect((await searchNicknames("devil's backbone", "TX")).map((h) => h.id)).toEqual(["backbone"]);
    expect(await searchNicknames("devil's backbone", "TN")).toEqual([]);
    // Short or filler words alone find nothing, and only matched states load.
    expect(await searchNicknames("the of", null)).toEqual([]);
    expect(await searchNicknames("ta", null)).toEqual([]);
    expect(new Set(asked)).toEqual(new Set(["TN", "TX"]));
  });

  it("has a nickname piece for every listed name, each with a state and route", async () => {
    const { NICKNAMES } = await import("../roadSearch");
    for (const n of NICKNAMES) {
      expect(n.names.length).toBeGreaterThan(0);
      expect(n.parts.length).toBeGreaterThan(0);
      for (const p of n.parts) expect(states.some((s) => s[1] === p.st)).toBe(true);
    }
  });
});
