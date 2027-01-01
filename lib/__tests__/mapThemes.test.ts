import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { baseStyle, roadLayers } from "../mapStyle";
import { applyTheme, baseVisibility, isLightMap, lookColors, MAP_STYLES, savedMapStyle, themedRoadLayers, themedScoreRamp, themedStyle } from "../mapThemes";

const css = readFileSync("app/globals.css", "utf8");
const layout = readFileSync("app/layout.tsx", "utf8");
const ids = MAP_STYLES.map((m) => m.id);

/** The app colors a style ends up with, following globals.css's own order. */
function colors(id: string): Record<string, string> {
  const light = isLightMap(id as (typeof ids)[number]);
  const out: Record<string, string> = {};
  for (const [, sel, body] of css.matchAll(/^(:root|html[^\s{]*) \{\n([^}]*)\}/gm)) {
    const applies = sel === ":root" || sel === `html[data-map="${id}"]` || (light && (sel === "html.light-ui[data-map]" || sel === `html.light-ui[data-map="${id}"]`));
    if (applies) for (const [, k, v] of body.matchAll(/(--[\w-]+): ([^;]+);/g)) out[k] = v;
  }
  return out;
}
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const paint = (id: (typeof ids)[number], layer: string, key: string) =>
  (themedStyle(baseStyle(), id).layers.find((l) => l.id === layer) as unknown as { paint: Record<string, string> }).paint[key];

describe("map styles", () => {
  it.each(ids)("%s: app text reads on every panel", (id) => {
    const c = colors(id);
    for (const on of ["--bg", "--panel", "--raised"])
      for (const text of ["--text", "--dim", "--faint", "--accent-text"])
        expect(contrast(c[text] === "var(--accent)" ? c["--accent"] : c[text], c[on]), `${text} on ${on}`).toBeGreaterThanOrEqual(4.5);
  });
  it.each(ids)("%s: place, water and park names read on the map", (id) => {
    const ground = paint(id, "ground", "background-color");
    expect(contrast(paint(id, "places", "text-color"), ground)).toBeGreaterThanOrEqual(7);
    expect(contrast(paint(id, "water-names", "text-color"), paint(id, "water-names", "text-halo-color"))).toBeGreaterThanOrEqual(4.5);
    for (const l of ["park-national", "park-natpark"]) expect(contrast(paint(id, l, "text-color"), paint(id, l, "text-halo-color"))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(ids)("%s: a National Park's fill and edge are its name's color", (id) => {
    expect(paint(id, "natpark", "fill-color")).toBe(paint(id, "park-natpark", "text-color"));
    expect(paint(id, "natpark-line", "line-color")).toBe(paint(id, "park-natpark", "text-color"));
  });
  it.each(ids)("%s: loads on the same ground color the map draws", (id) => {
    expect(colors(id)["--ground"]).toBe(paint(id, "ground", "background-color"));
  });
  it("every style is in the early script, light ones as light, and has a picture", () => {
    const lists = [...layout.matchAll(/\/\^\(([a-z|]+)\)\$\//g)].map((m) => m[1].split("|").sort());
    expect(lists).toContainEqual([...ids].sort());
    expect(lists).toContainEqual(ids.filter(isLightMap).sort());
  });
  it("has a swatch in every style's own colors, no two the same", () => {
    const all = [...ids, "satellite" as const].map((id) => Object.values(lookColors(id)));
    for (const c of all.flat()) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    expect(new Set(all.map((c) => c.join())).size).toBe(all.length);
  });
  it("keeps the scored roads' layers in every style", () => {
    const names = roadLayers().map((l) => l.id);
    for (const id of ids) expect(themedRoadLayers(roadLayers(), id).map((l) => l.id)).toEqual(expect.arrayContaining(names));
  });
  it.each(ids)("%s: the legend shows the colors its roads are drawn in", (id) => {
    const ramps = [...css.matchAll(/^(.*)\.legend \.ramp \{[^}]*linear-gradient\(90deg, ([^)]*)\)/gm)];
    const mine = ramps.filter(([, sel]) => sel === "" || sel.includes(`"${id}"`) || (isLightMap(id) && sel.startsWith("html.light-ui"))).at(-1)![2];
    expect(mine.split(", ")).toEqual((themedScoreRamp(id) as unknown[]).filter((v) => typeof v === "string" && v.startsWith("#")));
  });
  it("colors Relief and Trail Map by height, under the towns and water, and not over satellite photos", () => {
    for (const id of ids) {
      const order = themedStyle(baseStyle(), id).layers.map((l) => l.id);
      expect(order.includes("heights")).toBe(id === "relief" || id === "trail");
      if (order.includes("heights")) expect(order.indexOf("heights")).toBeLessThan(order.indexOf("residential"));
    }
    expect(baseVisibility(true).heights).toBe(false);
    expect(baseVisibility(false).heights).toBe(true);
  });
  it("keeps the height colors and their hills out to the whole country; other styles' hills stop at a state", () => {
    const from = (id: (typeof ids)[number], layer: string) => themedStyle(baseStyle(), id).layers.find((l) => l.id === layer)?.minzoom;
    for (const id of ["relief", "trail"] as const) expect([from(id, "heights"), from(id, "hillshade")]).toEqual([2.25, 2.25]);
    for (const id of ["dusk", "night", "golden", "neon", "daylight", "snow"] as const) expect(from(id, "hillshade")).toBe(5);
  });
  it("moves where the hills start when the style changes", () => {
    const calls: unknown[][] = [];
    const map = { getSource: () => true, getLayer: () => true, removeLayer: () => {}, setPaintProperty: () => {}, setLayerZoomRange: (...a: unknown[]) => calls.push(a) };
    applyTheme(map as never, "dusk", "relief");
    applyTheme(map as never, "relief", "dusk");
    expect(calls).toEqual([["hillshade", 2.25, 24], ["hillshade", 5, 24]]);
  });
  afterEach(() => vi.unstubAllGlobals());
  it("shows Night to a device that had Moonlight, and Dusk for one that no longer exists", () => {
    const had = (v: string | null) => {
      vi.stubGlobal("localStorage", { getItem: () => v });
      return savedMapStyle();
    };
    expect(had("moonlight")).toBe("night");
    expect(had("evergreen")).toBe("dusk");
    expect(had("golden")).toBe("golden");
    expect(layout).toContain("if(m==='moonlight')m='night'");
  });
});
