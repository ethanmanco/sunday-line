import { describe, expect, it } from "vitest";
import type { RouteStop } from "../dayRoute";
import { layout } from "../storyPoster";

const stop = (id: string, start: [number, number], end: [number, number], reversed = false): RouteStop => ({
  id, name: id, near: null, state: null, cell: null, start, end, line: "", miles: 1, reversed,
});

describe("story poster (13.12)", () => {
  it("fits every road in the box, in real places, in driving order", () => {
    const box = { x: 100, y: 200, w: 800, h: 400 };
    const lines = layout([stop("a", [-94, 32], [-93.9, 32.05]), stop("b", [-93.5, 32.2], [-93.4, 32.1], true)], box);
    for (const p of lines.flat()) {
      expect(p[0]).toBeGreaterThanOrEqual(box.x - 0.01);
      expect(p[0]).toBeLessThanOrEqual(box.x + box.w + 0.01);
      expect(p[1]).toBeGreaterThanOrEqual(box.y - 0.01);
      expect(p[1]).toBeLessThanOrEqual(box.y + box.h + 0.01);
    }
    // West is left, north is up, and a reversed road starts at its end.
    expect(lines[0][0][0]).toBeLessThan(lines[1][0][0]);
    expect(lines[1][0][0]).toBeGreaterThan(lines[1][1][0]);
    expect(lines[1][1][1]).toBeLessThan(lines[0][0][1]);
  });
});
