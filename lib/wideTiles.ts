/**
 * The first zoom out (plan 119). When a map square is missing, MapLibre draws a
 * coarser one in its place, but only if it already has it. After opening on
 * where you are it had none, so zooming out showed your area alone in the
 * middle of an empty map until it stopped, then the rest came all at once.
 *
 * This loads the coarser squares around the view while the map is resting and
 * puts them in the map's own store of squares it has shown before. They're the
 * ones a zoom out asks for anyway. MapLibre has no public way to do it, so this
 * uses the parts below and does nothing if a new version changes them
 * (the version is pinned, and lib/__tests__/wideTiles.test.ts checks for them).
 */
import type { Map as MLMap } from "maplibre-gl";

/** One step covers it: a zoom 5 square is about a state wide, so these reach across half the country. */
export const WIDE_ZOOMS = [5];

interface TileID { key: string }
interface Tile { tileID: TileID; uses: number; state: string; hasData(): boolean; getExpiryTimeout(): number | undefined }
interface TileManager {
  used?: boolean;
  getTileByID(key: string): Tile | undefined;
  getIds(): string[];
  _addTile(id: TileID): Tile;
  _removeTile(key: string): void;
  _unloadTile(tile: Tile): void;
  _outOfViewCache: { data: object; has(id: TileID): boolean; add(id: TileID, tile: Tile, expires: number | undefined): unknown };
}

/** The squares (x, y) of one zoom that a view this many pixels in size shows around a point. */
export function squaresAround(lng: number, lat: number, z: number, width: number, height: number): [number, number][] {
  const n = 2 ** z;
  const x = ((lng + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  const dx = width / 1024, dy = height / 1024;
  const out: [number, number][] = [];
  for (let j = Math.max(0, Math.floor(y - dy)); j <= Math.min(n - 1, Math.floor(y + dy)); j++) {
    for (let i = Math.max(0, Math.floor(x - dx)); i <= Math.min(n - 1, Math.floor(x + dx)); i++) out.push([i, j]);
  }
  return out;
}

/**
 * Load the coarser squares around the view that aren't in the map's store yet.
 * Call it whenever the map comes to rest; `asked` remembers what's on its way,
 * and what failed, so neither is asked for again.
 */
export function keepWide(map: MLMap, sources: string[], asked: Set<string>): void {
  const zoom = map.getZoom();
  const box = map.getContainer();
  const c = map.getCenter();
  const managers = (map.style as unknown as { tileManagers?: Record<string, TileManager> } | undefined)?.tileManagers;
  for (const source of sources) {
    const m = managers?.[source];
    if (!m?.used || !m._addTile || !m._removeTile || !m._outOfViewCache?.data) continue;
    const first = m.getTileByID(m.getIds()[0]);
    if (!first) continue;
    const ID = first.tileID.constructor as new (overscaledZ: number, wrap: number, z: number, x: number, y: number) => TileID;
    // A new filter or a new set of roads empties the store, by giving it a new object.
    const store = m._outOfViewCache.data;
    const waiting = new Set<Tile>();
    for (const z of WIDE_ZOOMS.filter((w) => w < Math.floor(zoom))) for (const [x, y] of squaresAround(c.lng, c.lat, z, box.clientWidth, box.clientHeight)) {
      const id = new ID(z, 0, z, x, y);
      if (asked.has(source + id.key) || m.getTileByID(id.key) || m._outOfViewCache.has(id)) continue;
      asked.add(source + id.key);
      const tile = m._addTile(id);
      // Ours too, so taking it off the map now doesn't cancel its download.
      tile.uses++;
      m._removeTile(id.key);
      waiting.add(tile);
    }
    if (!waiting.size) continue;
    let timer = 0;
    const check = () => {
      for (const t of waiting) {
        if (t.state === "loading") continue;
        waiting.delete(t);
        t.uses = 0;
        if (!t.hasData()) continue;
        asked.delete(source + t.tileID.key);
        // Not if it was made for the old roads, or the map moved out and has its own by now.
        if (m._outOfViewCache.data === store && !m.getTileByID(t.tileID.key) && !m._outOfViewCache.has(t.tileID)) m._outOfViewCache.add(t.tileID, t, t.getExpiryTimeout());
        else m._unloadTile(t);
      }
      if (waiting.size) timer = window.setTimeout(check, 60);
    };
    timer = window.setTimeout(check, 60);
    map.once("remove", () => window.clearTimeout(timer));
  }
}
