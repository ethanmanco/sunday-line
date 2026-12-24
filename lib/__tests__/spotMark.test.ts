import { describe, expect, it } from "vitest";
import { lightShade, markKind, MARK_GLYPH, ownerColor } from "../spotMark";
import { CATEGORY_LABEL, GROUP_COLORS, MINE_COLOR, PUBLIC_COLOR, spotFeatures, type Spot } from "../spots";

const spot = (over: Partial<Spot>): Spot => ({ id: "s", name: "Overlook", kind: "point", category: "scenic", lng: -93, lat: 36, line: null, ...over }) as Spot;

describe("spot marks (plan 116)", () => {
  it("has a drawing for every kind of place, and for saved roads", () => {
    for (const c of Object.keys(CATEGORY_LABEL)) expect(MARK_GLYPH[c as keyof typeof MARK_GLYPH], c).toBeTruthy();
    expect(markKind(spot({ kind: "road" }))).toBe("road");
    expect(markKind(spot({ category: null }))).toBe("other");
  });
  it("puts one mark halfway along a saved road", () => {
    const marks = spotFeatures([spot({ kind: "road", line: "_p~iF~ps|U_ulLnnqC" })], { bands: true }).features.filter((f) => f.properties?.mark);
    expect(marks).toHaveLength(1);
    expect(marks[0].properties?.mark).toMatch(/^road:#/);
    const [x, y] = (marks[0].geometry as GeoJSON.Point).coordinates;
    expect(x).toBeCloseTo(-120.575, 1);
    expect(y).toBeCloseTo(39.6, 1);
  });
  it("darkens every owner color on light maps", () => {
    const light = JSON.stringify(ownerColor(true));
    for (const c of [MINE_COLOR, PUBLIC_COLOR, ...GROUP_COLORS]) expect(light).toContain(lightShade(c));
    expect(lightShade("#ffffff")).toBe("#c2c2c2");
  });
});
