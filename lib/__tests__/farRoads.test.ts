import { gzipSync } from "node:zlib";
import type { Map as MLMap, MapGeoJSONFeature } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import { addFarProtocol, farPickable, farRoad, farSet, farSource, retryFar, showFar, unpack, watchFar } from "../farRoads";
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
  it("says when pieces didn't come, and asks again for just those (plan 182)", async () => {
    type Load = Parameters<Parameters<typeof addFarProtocol>[0]["addProtocol"]>[1];
    let load!: Load;
    addFarProtocol({ addProtocol: (_, f) => { load = f; } });
    const get = (url: string, stop = new AbortController()) => load({ url }, stop).catch(() => null);
    const heard: boolean[] = [];
    const stop = watchFar((out) => heard.push(out));
    const net = vi.spyOn(globalThis, "fetch");
    const last = () => heard[heard.length - 1];
    net.mockResolvedValue(new Response("", { status: 404 })); // no roads there
    await get("slfar://drivers/5/8/11");
    expect(last()).toBe(false);
    net.mockResolvedValue(new Response("", { status: 429 }));
    await get("slfar://drivers/5/8/12");
    net.mockResolvedValue(new Response("x"));
    await get("slfar://drivers/5/9/12");
    expect(last()).toBe(true); // one that came doesn't hide one that didn't
    const asked: unknown[] = [];
    const map = { getSource: () => ({}), refreshTiles: (...a: unknown[]) => asked.push(a) } as unknown as MLMap;
    retryFar(map);
    retryFar(map);
    expect(asked).toEqual([["sl-far", [{ z: 5, x: 8, y: 12 }]]]);
    expect(last()).toBe(false);
    // The map moved on: not a failure.
    const gone = new AbortController();
    gone.abort();
    net.mockRejectedValue(new Error("stopped"));
    await get("slfar://drivers/5/8/12", gone);
    expect(last()).toBe(false);
    await get("slfar://drivers/5/8/12");
    expect(last()).toBe(true);
    retryFar(map);
    stop();
    net.mockRestore();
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
  it("has a set for each view", () => {
    expect(["drivers", "scenic", "gravel", "all", "bounties"].map((v) => farSet(v as Parameters<typeof farSet>[0]))).toEqual(["drivers", "scenic", "gravel", "drivers", "bounties"]);
  });
});
