import type { Map as MLMap } from "maplibre-gl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cameraAt, cameraDetails, facing, monthText } from "../cameraInfo";

/** A map with a camera at 100,100 and a road through `roadX`. */
const map = (zoom: number, roadX: number) => ({
  getZoom: () => zoom,
  getLayer: (id: string) => id === "cam-dot",
  project: () => ({ x: 100, y: 100 }),
  queryRenderedFeatures: ([[x0], [x1]]: number[][], { layers }: { layers: string[] }) =>
    layers[0] === "cam-dot"
      ? (x0 <= 105 && x1 >= 95 ? [{ properties: { x: -93.7, y: 32.5 } }] : [])
      : (x0 <= roadX && x1 >= roadX ? [{ properties: { id: "r1" } }] : []),
}) as unknown as MLMap;
const tap = (m: MLMap, x: number, mouse = false) => cameraAt(m, { x, y: 100 }, mouse, ["sl-line"]);

describe("tapping a camera", () => {
  it("works once its direction shows, right on it", () => {
    expect(tap(map(15, 200), 100)).toEqual([-93.7, 32.5]);
    expect(tap(map(12, 200), 100)).toEqual([-93.7, 32.5]);
    expect(tap(map(11.9, 200), 100)).toBeNull();
    expect(tap(map(15, 200), 120)).toBeNull();
  });
  it("gives way to a road under the tap, not one beside it", () => {
    expect(tap(map(15, 102), 100)).toBeNull();
    expect(tap(map(15, 110), 100)).toEqual([-93.7, 32.5]);
  });
  it("comes before the road that is already open", () => {
    const on = (open: string[]) => cameraAt(map(15, 100), { x: 100, y: 100 }, true, ["sl-line"], open);
    expect(on(["r1"])).toEqual([-93.7, 32.5]);
    expect(on(["r2"])).toBeNull();
  });
  it("asks more of a mouse than a finger", () => {
    expect(tap(map(15, 200), 110)).toEqual([-93.7, 32.5]);
    expect(tap(map(15, 200), 110, true)).toBeNull();
  });
});

describe("camera details", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("come from the square's files, and the card still works without them", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("30_-90")) return { ok: false, status: 404 };
      const cameras = url.includes("/info/") ? [[-93.7, 32.5, 7, "Flock Safety", "", "pole", "2026-11", "traffic"], [-93.70005, 32.5, 9, "Leonardo", "", "", ""], [-93.6, 32.5, 8, "X", "", "", ""]] : [[-93.70005, 32.5, 55], [-93.7, 32.5, 235], [-93.6, 32.5, 90]];
      return { ok: true, json: async () => ({ cameras }) };
    }));
    expect(await cameraDetails([-93.7, 32.5])).toEqual({
      // The tapped one first, then the one on the same pole; not the one down the road.
      spots: [[-93.7, 32.5, 235], [-93.70005, 32.5, 55]], count: 2, faces: [235, 55], info: [
        { id: 7, maker: "Flock Safety", operator: "", mount: "pole", updated: "2026-11", zone: "traffic" },
        { id: 9, maker: "Leonardo", operator: "", mount: "", updated: "", zone: "" },
      ],
    });
    expect(await cameraDetails([-89.5, 30.5])).toEqual({ spots: [], count: 1, faces: [], info: [] });
  });
  it("read plainly", () => {
    expect(facing([235])).toBe("southwest");
    expect(facing([180, 359, 2, 91])).toBe("north, east and south");
    expect(facing([])).toBe("");
    expect(monthText("2026-11")).toBe("November 2026");
    expect(monthText("")).toBe("");
  });
});
