import { describe, expect, it } from "vitest";
import { roadChanges } from "../roadFeatures";
import type { LoadedRoad } from "../types";

const road = (id: string, overall = 70) => ({ id, name: `Road ${id}`, coords: [[0, 0], [1, 1]], scores: { overall, scenic: 40, twisty: 50 } }) as unknown as LoadedRoad;
const many = (n: number, from = 0) => Array.from({ length: n }, (_, i) => road(`r${from + i}`));

describe("roadChanges (plan 67)", () => {
  it("sends every road the first time", () => {
    const { next, diff } = roadChanges(new Map(), many(3), "overall");
    expect(diff).toBeNull();
    expect([...next.keys()]).toEqual(["r0", "r1", "r2"]);
  });

  it("sends only what came and went", () => {
    const before = many(10);
    const { next } = roadChanges(new Map(), before, "overall");
    const after = roadChanges(next, [...before.slice(1), ...many(2, 10)], "overall");
    expect(after.diff?.remove).toEqual(["r0"]);
    expect(after.diff?.add?.map((f) => f.properties?.id)).toEqual(["r10", "r11"]);
    expect(after.next.size).toBe(11);
  });

  it("sends a road again when its score or line changed, and nothing when nothing did", () => {
    const before = many(10);
    const { next } = roadChanges(new Map(), before, "overall");
    expect(roadChanges(next, before, "overall").diff).toEqual({ add: [], remove: [] });
    const changed = [road("r0", 90), ...before.slice(1)];
    expect(roadChanges(next, changed, "overall").diff?.add).toHaveLength(1);
  });

  it("sends every road when the score shown changes, and draws a road listed twice once", () => {
    const before = many(10);
    const { next } = roadChanges(new Map(), before, "overall");
    expect(roadChanges(next, before, "scenic").diff).toBeNull();
    expect(roadChanges(new Map(), [...before, before[0]], "overall").next.size).toBe(10);
  });
});
