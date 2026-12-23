import { describe, expect, it, vi } from "vitest";
import { startWarp, warpWorker } from "@/lib/warp";

/** Both are sent to the browser as text, so they must run with nothing around them. */
describe("the loading picture", () => {
  it("draws from its text alone, and lets go of its memory when hidden", () => {
    const calls: string[] = [];
    const gl = new Proxy({}, { get: (_, k) => (...a: unknown[]) => { calls.push(String(k)); if (k === "drawArrays") points = Number(a[2]); return {}; } });
    let points = 0;
    const canvas = { width: 0, height: 0, getContext: () => gl };
    const frames: ((now: number) => void)[] = [];
    const scope = { onmessage: (() => {}) as (e: unknown) => void, requestAnimationFrame: (f: (now: number) => void) => frames.push(f) };
    new Function("self", `(${warpWorker})()`)(scope);
    scope.onmessage({ data: { canvas, w: 1000, h: 600, x: 600, dpr: 2 } });
    for (let i = 0; i < 5; i++) frames.shift()?.(16 * i + 1);
    expect([canvas.width, canvas.height]).toEqual([2000, 1200]);
    expect(calls.filter((c) => c === "drawArrays").length).toBeGreaterThan(3);
    expect(points).toBeGreaterThan(3000);
    scope.onmessage({ data: { go: false } });
    expect(canvas.width).toBe(1);
  });
  it("starts from its text alone, and gives up quietly in an old browser", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("HTMLCanvasElement", class {});
    expect(() => new Function("box", "code", `(${startWarp})(box, code)`)({ querySelector: () => null }, "")).not.toThrow();
    vi.unstubAllGlobals();
  });
});
