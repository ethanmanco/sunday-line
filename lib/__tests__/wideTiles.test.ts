import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { squaresAround, WIDE_ZOOMS } from "../wideTiles";

describe("the first zoom out (plan 119)", () => {
  it("covers a desktop's view around Shreveport", () => {
    const at = squaresAround(-93.7, 32.5, 5, 1920, 1000);
    expect(at).toContainEqual([7, 12]);
    expect(at.length).toBeLessThanOrEqual(15);
    const xs = at.map(([x]) => x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(3);
  });

  it("stays on the map at its edges", () => {
    for (const [x, y] of squaresAround(-179.9, 71, 5, 3000, 2000)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
    }
  });

  it("fits in the map's own store of squares", () => {
    // MapLibre keeps five views' worth; more than that would push out what was just loaded.
    const all = WIDE_ZOOMS.flatMap((z) => squaresAround(-93.7, 32.5, z, 1920, 1000));
    expect(all.length).toBeLessThan((Math.ceil(1920 / 512) + 1) * (Math.ceil(1000 / 512) + 1) * 5);
  });

  it("still matches this MapLibre's insides", () => {
    const src = readFileSync("node_modules/maplibre-gl/src/tile/tile_manager.ts", "utf8");
    for (const part of ["_addTile(tileID: OverscaledTileID): Tile", "_removeTile(id: string): void", "_unloadTile(tile: Tile): void", "_outOfViewCache.has(parentId)", "if (tile.uses > 0)"]) expect(src).toContain(part);
    const store = readFileSync("node_modules/maplibre-gl/src/tile/tile_cache.ts", "utf8");
    expect(store).toContain("this.data = {}");
  });
});
