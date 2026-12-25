import { describe, expect, it } from "vitest";
import { canKeepSpot, freshKept, keptSpot, roadTiles, type KeptRoad } from "../offline";
import type { Spot } from "../spots";

describe("roadTiles (11.83)", () => {
  // About 10 km of road east of Shreveport.
  const road: [number, number][] = [[-93.6, 32.5], [-93.55, 32.52], [-93.5, 32.51]];

  it("covers the road at every zoom; zoomed out, only the road's own tiles", () => {
    const t = roadTiles(road, 5, 14);
    for (let z = 5; z <= 14; z++) expect(t.some((k) => k.startsWith(`${z}/`))).toBe(true);
    expect(t.filter((k) => k.startsWith("5/"))).toHaveLength(1);
    expect(t.filter((k) => k.startsWith("9/")).length).toBeGreaterThanOrEqual(9);
  });

  it("stays a strip along the road, not the whole box, zoomed in", () => {
    const z14 = roadTiles(road, 14, 14);
    expect(z14.length).toBeGreaterThan(10);
    expect(z14.length).toBeLessThan(40);
  });
});

describe("spots kept offline (plan 135)", () => {
  const spot = (o: Partial<Spot> = {}): Spot => ({
    id: "s1", owner_id: "me", kind: "point", name: "Overlook", description: null, category: null, lat: 35, lng: -92, road_id: null, road_region: null,
    start_frac: null, end_frac: null, line: null, show_on_profile: false, public_status: "none", public_note: null, submitted_at: null, reviewed_at: null, created_at: "", ...o,
  });
  const keep = (s: Spot, o: Partial<KeptRoad> = {}): KeptRoad => ({ id: s.id, name: s.name, near: null, state: null, cell: "", bytes: 1, at: "", urls: [], spot: s, ...o });
  const road = { ...keep(spot()), id: "abcabcabcabc", cell: "35_-92", spot: undefined };

  it("are yours or public, not one only a private group shows you", () => {
    expect(canKeepSpot(spot(), "me")).toBe(true);
    expect(canKeepSpot(spot(), "you")).toBe(false);
    expect(canKeepSpot(spot(), null)).toBe(false);
    expect(canKeepSpot(spot({ public_status: "approved" }), null)).toBe(true);
  });
  it("are found by the spot or the road it's on", () => {
    expect(keptSpot([keep(spot())], spot())).not.toBeNull();
    expect(keptSpot([road], spot({ road_id: "abcabcabcabc" }))).not.toBeNull();
    expect(keptSpot([road], spot())).toBeNull();
  });
  it("go when you sign out, or someone else signs in, and stay when it isn't known", () => {
    const list = [keep(spot()), road, keep(spot({ id: "s2", owner_id: "you", public_status: "approved" }))];
    expect(freshKept(list, null, null, null).map((k) => k.id)).toEqual(["abcabcabcabc", "s2"]);
    expect(freshKept(list, "you", [], null).map((k) => k.id)).toEqual(["abcabcabcabc"]);
    expect(freshKept(list, undefined, null, null)).toEqual(list);
    expect(freshKept(list, "me", null, null)).toEqual(list);
  });
  it("leave the scored road under them kept", () => {
    const both = keep(spot({ kind: "road" }), { id: "abcabcabcabc", cell: "35_-92", roadName: "Highway 9" });
    const [k] = freshKept([both], null, null, null);
    expect([k.id, k.spot]).toEqual(["abcabcabcabc", undefined]);
    // Under its own name, not what you called it.
    expect(JSON.stringify(k)).not.toMatch(/Overlook/);
  });
  it("follow the real ones: edited, deleted, off the public map", () => {
    const list = [keep(spot())];
    expect(freshKept(list, "me", [spot({ name: "Better name" })], null)[0].name).toBe("Better name");
    expect(freshKept(list, "me", [spot()], null)[0]).toBe(list[0]);
    expect(freshKept(list, "me", [], null)).toEqual([]);
    const theirs = [keep(spot({ owner_id: "you", public_status: "approved" }))];
    expect(freshKept(theirs, "me", [], [{ id: "s1" }])).toHaveLength(1);
    expect(freshKept(theirs, "me", [], [])).toEqual([]);
    expect(freshKept(theirs, undefined, null, null)).toHaveLength(1);
  });
  it("don't keep which private groups they're in", () => {
    const [k] = freshKept([keep(spot())], "me", [spot({ name: "New", group_ids: ["g"], group_name: "Secret" })], null);
    expect(JSON.stringify(k)).not.toMatch(/Secret|group_/);
  });
});
