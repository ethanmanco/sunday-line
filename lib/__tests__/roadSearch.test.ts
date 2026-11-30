import { afterEach, describe, expect, it, vi } from "vitest";
import places from "../../public/data/places.json";
import { searchRoads, statesForView, viewCenter } from "../roadSearch";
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

  it("without a view, uses the states at the point", () => {
    expect(statesForView(states, null, [-93.75, 32.5]).sort()).toEqual(["LA", "TX"]);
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
});
