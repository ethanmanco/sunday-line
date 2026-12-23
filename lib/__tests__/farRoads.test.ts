import { gzipSync } from "node:zlib";
import type { Map as MLMap, MapGeoJSONFeature } from "maplibre-gl";
import { describe, expect, it } from "vitest";
import { farPickable, farRoad, farSet, farSource, showFar, unpack } from "../farRoads";
import { cellKey } from "../roadData";

describe("farRoads (plan 86)", () => {
  it("reads a road's ID and square from its tile", () => {
    // The pipeline's square number: test_far.py.
    const f = { id: parseInt("0e7cd41f5829", 16), properties: { sq: 35 * 360 + (-84 + 180) } } as unknown as MapGeoJSONFeature;
    expect(farRoad(f)).toEqual({ id: "0e7cd41f5829", cell: cellKey(35.5, -83.5) });
    expect(farRoad({ properties: { score: 60 } } as unknown as MapGeoJSONFeature)).toBeNull();
  });
  it("looks for a road only in tiles that name them (plan 89)", () => {
    expect(farPickable(5.99)).toBe(false);
    expect(farPickable(farSource().maxzoom)).toBe(true);
  });
  it("unpacks a gzipped tile, and leaves one a server unpacked", async () => {
    const raw = new Uint8Array([26, 3, 1, 2, 3]);
    const zipped = gzipSync(raw);
    const data = zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
    expect([...new Uint8Array(await unpack(data))]).toEqual([...raw]);
    expect(await unpack(raw.buffer)).toBe(raw.buffer);
  });
  it("asks for a view's roads only once the frame is drawn, and only the last view's (plan 96)", () => {
    const asked: string[][] = [];
    const waiting: (() => void)[] = [];
    const map = {
      getLayer: () => ({}), getSource: () => ({ setTiles: (t: string[]) => asked.push(t) }), setFilter() {}, setLayoutProperty() {}, triggerRepaint() {},
      once: (_: string, f: () => void) => waiting.push(f),
    } as unknown as MLMap;
    const frame = () => waiting.splice(0).forEach((f) => f());
    showFar(map, { set: "drivers", minMiles: 0 });
    frame();
    expect(asked).toEqual([]);
    showFar(map, { set: "scenic", minMiles: 0 });
    showFar(map, { set: "gravel", minMiles: 0 });
    expect(asked).toEqual([]);
    frame();
    expect(asked).toEqual([["slfar://gravel/{z}/{x}/{y}"]]);
  });
  it("has a set for each view but Bounties", () => {
    expect(["drivers", "scenic", "gravel", "all", "bounties"].map((v) => farSet(v as Parameters<typeof farSet>[0]))).toEqual(["drivers", "scenic", "gravel", "drivers", null]);
  });
});
