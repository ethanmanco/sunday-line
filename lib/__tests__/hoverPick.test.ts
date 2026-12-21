import { describe, expect, it } from "vitest";
import { distToLine, HOVER_PX, KEEP_PX, pickHover } from "../hoverPick";

describe("distToLine", () => {
  it("measures to the nearest point of the line, ends included", () => {
    const line = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    expect(distToLine({ x: 5, y: 4 }, line)).toBe(4);
    expect(distToLine({ x: 13, y: 4 }, line)).toBe(5);
  });
});

describe("pickHover", () => {
  it("lights a road within the room around it, not past it", () => {
    expect(pickHover(new Map([["a", HOVER_PX - 1]]), null)).toBe("a");
    expect(pickHover(new Map([["a", HOVER_PX + 1]]), null)).toBe(null);
  });
  it("gives the light to the closer of two roads", () => {
    expect(pickHover(new Map([["a", 6], ["b", 2]]), null)).toBe("b");
  });
  it("keeps the lit road a little farther out, and against a neighbor only slightly closer", () => {
    expect(pickHover(new Map([["a", KEEP_PX - 1]]), "a")).toBe("a");
    expect(pickHover(new Map([["a", 5], ["b", 4]]), "a")).toBe("a");
    expect(pickHover(new Map([["a", 7], ["b", 1]]), "a")).toBe("b");
    expect(pickHover(new Map([["a", KEEP_PX + 1]]), "a")).toBe(null);
  });
});
