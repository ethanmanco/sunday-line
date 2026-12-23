"""Every road on the zoomed-out map (docs/plan.md 86).

    python -m pipeline far

The map loads whole squares only when zoomed in. Further out it had the top two
roads per square, then the top eight, so the rest appeared all at once. These
are vector tiles with all of them, thin enough to load faster than one square:

    public/data/us/far/<view>/<z>/<x>/<y>.pbf   (gzipped; next.config.ts says so)

One set per view, each with the score that colors it. Zooms 0 to 5 are lines
only, grouped by score, without the roads that would land on a better road's
pixels. Zoom 6 has each road's ID and length, so a tap can open it (and its square, to find the rest).
"""
from __future__ import annotations

import gzip
import json
import math
import shutil
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import shapely

from .polyline import decode

DEST = Path(__file__).resolve().parents[1] / "public" / "data" / "us"
EXTENT = 4096
TILE_PX = 512
LINES_ONLY = (0, 1, 2, 3, 4, 5)  # from 0: a phone showing Alaska too is under zoom 2
WITH_IDS = (6,)  # drawn up to zoom 10 or so, where the whole squares have taken over
MIN_SCENIC = 50                                     # lib/roads.ts MIN_SCENIC
NOT_SCENIC = ("neighborhood", "off-road", "motor")  # and NOT_SCENIC


def score_in(view: str, r: dict) -> int | None:
    """A road's score in a view, None if the view leaves it out (inView in lib/roads.ts)."""
    s = r["scores"]
    if view == "drivers":
        return s["overall"] if r["category"] == "drivers" else None
    if view == "gravel":
        return s["twisty"] if r["category"] == "gravel" else None
    if view == "bounties":
        return s["overall"] if r["category"] == "unsure" else None
    if r["category"] in ("gravel", "unsure") or s["scenic"] < MIN_SCENIC:
        return None
    return None if any(w in e for e in r["excluded"] for w in NOT_SCENIC) else s["scenic"]


VIEWS = ("drivers", "scenic", "gravel", "bounties")


def square(bbox: list[float]) -> int:
    """A road's square (tiles.cell_key) as one number."""
    w, s, e, n = bbox
    return math.floor((s + n) / 2) * 360 + math.floor((w + e) / 2) + 180


# ---- The Mapbox vector tile format, as much of it as lines need ----

def _varint(n: int) -> bytes:
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    out.append(n)
    return bytes(out)


def _field(num: int, data: bytes) -> bytes:
    return _varint(num << 3 | 2) + _varint(len(data)) + data


def _zigzag(n: int) -> int:
    return n * 2 if n >= 0 else -n * 2 - 1


def _geometry(lines: list[list[tuple[int, int]]]) -> bytes:
    out = bytearray()
    x = y = 0
    for line in lines:
        for i, (px, py) in enumerate(line):
            if i == 0:
                out += _varint(1 << 3 | 1)
            elif i == 1:
                out += _varint((len(line) - 1) << 3 | 2)
            out += _varint(_zigzag(px - x)) + _varint(_zigzag(py - y))
            x, y = px, py
    return bytes(out)


def encode_tile(features: list[dict]) -> bytes:
    """Features: lines (in tile units), props (whole numbers), and maybe an id."""
    keys: dict[str, int] = {}
    values: dict[int, int] = {}
    body = bytearray()
    for f in features:
        tags = b"".join(_varint(keys.setdefault(k, len(keys))) + _varint(values.setdefault(v, len(values))) for k, v in f["props"].items())
        one = (_varint(1 << 3) + _varint(f["id"]) if "id" in f else b"") + _field(2, tags) + _varint(3 << 3) + _varint(2) + _field(4, _geometry(f["lines"]))
        body += _field(2, one)
    layer = _varint(15 << 3) + _varint(2) + _field(1, b"roads") + bytes(body)
    layer += b"".join(_field(3, k.encode()) for k in keys)
    layer += b"".join(_field(4, _varint(5 << 3) + _varint(v)) for v in values)
    layer += _varint(5 << 3) + _varint(EXTENT)
    return _field(3, layer)


# ---- Tiles ----

def mercator(coords: np.ndarray) -> np.ndarray:
    """[lon, lat] rows to 0..1 across the world, y down."""
    lat = np.radians(coords[:, 1])
    return np.column_stack([(coords[:, 0] + 180) / 360, 0.5 - np.log(np.tan(np.pi / 4 + lat / 2)) / (2 * np.pi)])


def thin(roads: list[tuple], z: int) -> list[tuple]:
    """Roads that show at this zoom: best first, one is left out when most of it
    would land on spots (three quarters of a pixel) a better road already has."""
    cells = 2 ** z * TILE_PX * 4 // 3
    taken: set[int] = set()
    out = []
    for r in roads:
        p = r[2] * cells
        steps = np.maximum(np.abs(np.diff(p, axis=0)).max(axis=1).astype(int), 1)
        pts = np.concatenate([p[i] + (p[i + 1] - p[i]) * np.linspace(0, 1, n + 1)[:, None] for i, n in enumerate(steps)]).astype(np.int64)
        here = set((pts[:, 0] * cells + pts[:, 1]).tolist())
        if len(here - taken) * 3 >= len(here):
            out.append(r)
        taken |= here
    return out


def view_tiles(view: str, roads: list[tuple], dest: Path) -> dict[int, tuple[int, int, int]]:
    """Write a view's tiles. Each road: (score, id, line 0..1, its number tags for the near zooms)."""
    if not roads:
        return {}
    roads = sorted(roads, key=lambda r: (-r[0], r[1]))
    lines = shapely.linestrings(np.concatenate([r[2] for r in roads]), indices=np.repeat(np.arange(len(roads)), [len(r[2]) for r in roads]))
    sizes = {}
    for z in (*LINES_ONLY, *WITH_IDS):
        world = 2 ** z * EXTENT
        # A third of a pixel, seen one zoom closer; the last ones are seen closer still.
        simple = shapely.simplify(lines, 0.33 / (TILE_PX * 2 ** (z + (1 if z in LINES_ONLY else 2))))
        drawn = [(s, rid, shapely.get_coordinates(g), tags) for (s, rid, _, tags), g in zip(roads, simple)]
        if z in LINES_ONLY:
            drawn = thin(drawn, z)
        tiles: dict[tuple[int, int], list] = defaultdict(list)
        for s, rid, p, tags in drawn:
            q = np.rint(p * world).astype(np.int64)
            keep = np.append(True, np.any(np.diff(q, axis=0) != 0, axis=1))
            q = q[keep]
            if len(q) < 2:
                q = np.vstack([q[0], q[0] + [2, 0]])  # shorter than a tile unit: a dot
            # Every tile a stretch of it touches, with room for the line's own width.
            a = np.minimum(q[:-1], q[1:]) - 40 >> 12
            b = np.maximum(q[:-1], q[1:]) + 40 >> 12
            for x, y in {(x, y) for (x0, y0), (x1, y1) in zip(a.tolist(), b.tolist()) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)}:
                tiles[x, y].append((s, rid, [(px - x * EXTENT, py - y * EXTENT) for px, py in q.tolist()], tags))
        total = big = 0
        for (x, y), rows in tiles.items():
            if z in LINES_ONLY:
                by: dict[int, list] = defaultdict(list)
                for s, _, line, _t in rows:
                    by[s].append(line)
                # Near ones next to each other: smaller numbers, a smaller file.
                feats = [{"props": {"score": s}, "lines": sorted(ls, key=lambda v: (v[0][1] >> 7, v[0][0]))} for s, ls in sorted(by.items())]
            else:
                feats = [{"props": {"score": s, **t}, "lines": [line], "id": int(rid, 16)} for s, rid, line, t in reversed(rows)]
            data = gzip.compress(encode_tile(feats), 9, mtime=0)
            out = dest / view / str(z) / str(x)
            out.mkdir(parents=True, exist_ok=True)
            (out / f"{y}.pbf").write_bytes(data)
            total += len(data)
            big = max(big, len(data))
        sizes[z] = (len(tiles), total, big)
    return sizes


def _one_view(args: tuple[str, str, str]) -> tuple[str, int, dict]:
    view, src, dest = args
    roads = []
    for f in sorted(Path(src).glob("*.json")):
        if f.name.startswith("names-"):
            continue
        for r in json.loads(f.read_text(encoding="utf-8"))["roads"]:
            s = score_in(view, r)
            if s is not None:
                roads.append((s, r["id"], mercator(np.array(decode(r["line"]))), {"len": round(r["length_m"] / 160.9344), "sq": square(r["bbox"])}))
    return view, len(roads), view_tiles(view, roads, Path(dest))


def write_far(src: Path, dest: Path) -> None:
    """All views' tiles from the map's squares in `src`, into a new folder `dest`."""
    with ProcessPoolExecutor(4) as pool:
        for view, n, sizes in pool.map(_one_view, [(v, str(src), str(dest)) for v in VIEWS]):
            print(f"far {view}: {n} roads; " + ", ".join(f"z{z} {c} tiles {t // 1000} KB (largest {b // 1000})" for z, (c, t, b) in sizes.items()))


def main() -> None:
    """For a release built before these: from the map's squares in public/data/us/map."""
    new = DEST / "far.new"
    shutil.rmtree(new, ignore_errors=True)
    write_far(DEST / "map", new)
    shutil.rmtree(DEST / "far", ignore_errors=True)
    new.rename(DEST / "far")
