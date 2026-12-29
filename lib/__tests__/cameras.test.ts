import { afterEach, describe, expect, it, vi } from "vitest";
import { alongLine, cameraBox, cameraFeatures, camerasAlongEach, deflockLink } from "../cameras";

describe("cameraBox", () => {
  it("covers what the layer's farthest zoom shows, and a little more", () => {
    const far = cameraBox(-93.7, 32.5, 8, 1440, 900);
    // 1440 px at zoom 8 is about 4 degrees across.
    expect(far[2] - far[0]).toBeGreaterThan(3.96);
    expect(far[2] - far[0]).toBeLessThan(6);
    expect(far[0]).toBeLessThan(-95.7);
    expect((far[1] + far[3]) / 2).toBeCloseTo(32.5);
  });
});

describe("cameraFeatures", () => {
  it("makes a dot per camera, or a wedge per direction", () => {
    const points: [number, number, ...number[]][] = [[-93.7, 32.4, 90, 270], [-92.1, 34.7]];
    expect(cameraFeatures(points).features.map((f) => f.geometry.coordinates)).toEqual([[-93.7, 32.4], [-92.1, 34.7]]);
    expect(cameraFeatures(points, true).features.map((f) => f.properties.d)).toEqual([90, 270]);
  });
});

describe("deflockLink", () => {
  it("opens DeFlock's map on the middle of the view", () => {
    expect(deflockLink([-94, 32, -93, 33])).toBe("https://maps.deflock.org/?lat=32.5000&lng=-93.5000&zoom=10.1");
  });
  it("falls back to their whole map with no view yet", () => {
    expect(deflockLink(null)).toBe("https://maps.deflock.org");
  });
});

describe("alongLine", () => {
  // East along 32.5 north; 0.0002 degrees of latitude is 22 m, 0.0004 is 45 m.
  const road: [number, number][] = [[-93.8, 32.5], [-93.7, 32.5]];
  it("counts roadside cameras, not ones a block away or past the end", () => {
    expect(alongLine([[-93.75, 32.5002, 90], [-93.75, 32.4998], [-93.75, 32.5004], [-93.699, 32.5]], road))
      .toEqual([[-93.75, 32.5002], [-93.75, 32.4998]]);
  });
  it("has none for a line that isn't one", () => {
    expect(alongLine([[-93.8, 32.5]], [[-93.8, 32.5]])).toEqual([]);
  });
});

describe("camerasAlongEach", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("loads each square once and keeps each road's own cameras", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url.split("/").pop()!);
      return { ok: true, json: async () => (url.endsWith("index.json") ? { squares: { "32_-94": 2 } } : { cameras: [[-93.75, 32.5], [-93.75, 32.6, 90]] }) };
    });
    const a: [number, number][] = [[-93.8, 32.5], [-93.7, 32.5]], b: [number, number][] = [[-93.8, 32.6], [-93.7, 32.6]];
    expect(await camerasAlongEach([a, b, []])).toEqual([[[-93.75, 32.5]], [[-93.75, 32.6]], []]);
    expect(asked).toEqual(["index.json", "32_-94.json"]);
  });
});
