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

  it("finds a road by another name the map has for it, and shows both (plan 177)", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ roads: [
      ["a", "NC 209", "Hot Springs", -82.8, 35.7, 90, "35_-83", ["The Rattler", "Spring Creek Road"]],
      ["b", "Rattler Lane", "Boone", -81.6, 36.2, 50, "36_-82"],
    ] }) }));
    let got: { name: string; also?: string }[] = [];
    await searchRoads("rattler", ["H1"], [-82.8, 35.7], 5, (h) => ((got = h), true));
    expect(got.map((h) => [h.name, h.also])).toEqual([["Rattler Lane", undefined], ["The Rattler", "NC 209"]]);
    await searchRoads("nc 209", ["H1"], [-82.8, 35.7], 5, (h) => ((got = h), true));
    expect(got.map((h) => [h.name, h.also])).toEqual([["NC 209", undefined]]);
  });

  it("finds famous roads by nickname and scenic byways, from anywhere, with one small file", async () => {
    const asked: string[] = [];
    const row = (id: string, st: string, overall: number, name = `Road ${id}`) => [id, name, "Town", st, -84, 35, overall, "c1"];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      return { ok: true, json: async () => ({
        nicknames: [
          { names: ["Tail of the Dragon", "Deals Gap"], roads: [row("dragon", "TN", 82, "Calderwood Highway (US 129)")] },
          { names: ["Back of the Dragon"], roads: [row("back", "VA", 90)] },
          { names: ["Dragon Loop"], roads: [row("loop1", "WI", 60), row("loop2", "WI", 70)] },
          { names: ["Devil's Backbone"], roads: [row("backbone", "TX", 65)] },
        ],
        byways: [{ names: ["Dragon Valley Scenic Byway"], roads: [row("dragon", "TN", 82), row("valley", "TN", 50)] }],
      }) };
    });
    const ids = async (q: string, st: string | null = null) => {
      const { nicknames, byways } = await searchNicknames(q, st);
      return [nicknames.map((h) => h.id), byways.map((h) => h.id)];
    };
    const [hit] = (await searchNicknames("tail of the drag", null)).nicknames;
    expect(hit).toMatchObject({ id: "dragon", name: "Tail of the Dragon", also: "Calderwood Highway (US 129)", state: "TN", cell: "c1" });
    expect((await searchNicknames("deals gap", null)).nicknames[0].name).toBe("Tail of the Dragon");
    // A name that starts with what was typed first, then the best road; a road shows once.
    expect(await ids("dragon")).toEqual([["loop2", "loop1", "back", "dragon"], ["valley"]]);
    expect(await ids("devils backbone")).toEqual([["backbone"], []]);
    expect(await ids("devil's backbone", "TX")).toEqual([["backbone"], []]);
    expect(await ids("devil's backbone", "TN")).toEqual([[], []]);
    // Short or filler words alone find nothing.
    expect(await ids("the of")).toEqual([[], []]);
    expect(await ids("ta")).toEqual([[], []]);
    expect(asked).toEqual(["/data/us/nicknames.json"]);
  });
});
