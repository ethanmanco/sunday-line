import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { markKind, MARK_GLYPH, ownerColor } from "../spotMark";
import { CATEGORY_LABEL, GROUP_COLORS, lightShade, MINE_COLOR, PUBLIC_COLOR, spotFeatures, type Spot } from "../spots";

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
    const shades = [MINE_COLOR, PUBLIC_COLOR, ...GROUP_COLORS].map(lightShade);
    for (const c of shades) expect(light).toContain(c);
    expect(new Set(shades).size).toBe(shades.length);
    const css = readFileSync("app/globals.css", "utf8");
    for (const c of [MINE_COLOR, PUBLIC_COLOR, ...GROUP_COLORS]) expect(css).toContain(`--own-${c.slice(1)}: ${lightShade(c)};`);
  });
  it("draws yours and your groups' roads in their own color, and only those", () => {
    const own = (over: Partial<Spot>, me: string | null = null) =>
      spotFeatures([spot({ kind: "road", line: "_p~iF~ps|U_ulLnnqC", owner_id: "u", ...over })], { bands: true, me }).features
        .filter((f) => f.geometry.type === "LineString").every((f) => f.properties?.own);
    expect(own({}, "u")).toBe(true);
    expect(own({ colors: [GROUP_COLORS[3], GROUP_COLORS[5]] })).toBe(true);
    expect(own({})).toBe(false);
  });
});
