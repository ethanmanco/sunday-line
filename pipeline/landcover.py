"""Forest and water cover from ESA WorldCover 10 m (2021, CC BY 4.0).

The region is read once into a coarser grid (3 x 3 pixels, about 25 to 30 m)
holding the share of each cell that is tree cover, open water, or wetland.
Shares are stored as pixel counts (0 to 9) in one byte each, so a whole state
fits in memory (a float grid for Texas would need about 40 GB).

SUNDAY_LINE_LANDCOVER_ON_DISK=1 keeps the four grids in files in the data
folder's tmp/ instead (plan 64): the same numbers, read through the disk cache.
Alaska's road-system box needs about 7.7 GB of grids, more than this PC had free.
"""
from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
import rasterio
from rasterio.windows import from_bounds

from . import rasters
from .rasters import BUILT, TREE, WATER, WORLDCOVER_GLOB, WORLDCOVER_PIX
from .units import M_PER_DEG_LAT

WETLAND = (rasters.WETLAND, rasters.MANGROVE)   # herbaceous wetland, mangroves
NATIVE = WORLDCOVER_PIX   # WorldCover pixel size, degrees
BLOCK = 3


class Landcover:
    def __init__(self, tile_dir: Path, bbox):
        w, s, e, n = bbox
        self.cell = NATIVE * BLOCK
        self.w, self.n = w, n
        cols = int(math.ceil((e - w) / self.cell))
        rows = int(math.ceil((n - s) / self.cell))
        if os.environ.get("SUNDAY_LINE_LANDCOVER_ON_DISK") == "1":
            from .config import DATA_DIR

            tmp = DATA_DIR / "tmp"
            tmp.mkdir(parents=True, exist_ok=True)
            # A new file of zeros each time; delete tmp/landcover_*.u8 after the run.
            grid = lambda name: np.memmap(tmp / f"landcover_{name}.u8", np.uint8, "w+", shape=(rows, cols))  # noqa: E731
        else:
            grid = lambda name: np.zeros((rows, cols), np.uint8)  # noqa: E731
        self.tree = grid("tree")
        self.water = grid("water")
        self.wetland = grid("wetland")
        self.built = grid("built")
        self.covered = False
        for path in sorted(tile_dir.glob(WORLDCOVER_GLOB)):
            self._add(path, bbox)

    def _add(self, path: Path, bbox):
        w, s, e, n = bbox
        with rasterio.open(path) as ds:
            b = ds.bounds
            ix_w, ix_s = max(w, b.left), max(s, b.bottom)
            ix_e, ix_n = min(e, b.right), min(n, b.top)
            if ix_w >= ix_e or ix_s >= ix_n:
                return
            win = from_bounds(ix_w, ix_s, ix_e, ix_n, ds.transform).round_offsets().round_lengths()
            arr = ds.read(1, window=win)
            tr = ds.window_transform(win)
        self.covered = True
        h = arr.shape[0] // BLOCK * BLOCK
        wd = arr.shape[1] // BLOCK * BLOCK
        arr = arr[:h, :wd]

        def frac(mask):
            # Pixel count per cell (0 to BLOCK * BLOCK); window_means turns it into a share.
            return mask.reshape(h // BLOCK, BLOCK, wd // BLOCK, BLOCK).sum(axis=(1, 3), dtype=np.uint8)

        r0 = int(round((self.n - tr.f) / self.cell))
        c0 = int(round((tr.c - self.w) / self.cell))
        for target, mask in (
            (self.tree, arr == TREE),
            (self.water, arr == WATER),
            # Not np.isin: numpy 2.4 mis-indexes uint8 pixels with it (IndexError).
            (self.wetland, (arr == WETLAND[0]) | (arr == WETLAND[1])),
            (self.built, arr == BUILT),
        ):
            f = frac(mask)
            rr = slice(max(r0, 0), min(r0 + f.shape[0], target.shape[0]))
            cc = slice(max(c0, 0), min(c0 + f.shape[1], target.shape[1]))
            target[rr, cc] = f[rr.start - r0 : rr.stop - r0, cc.start - c0 : cc.stop - c0]

    def window_means(self, lonlat: np.ndarray, radius_m: float, layer: str) -> np.ndarray:
        """Mean share of `layer` within roughly radius_m of each point."""
        arr = getattr(self, layer)
        out = np.zeros(len(lonlat))
        for i, (lon, lat) in enumerate(lonlat):
            r = int((self.n - lat) / self.cell)
            c = int((lon - self.w) / self.cell)
            ry = max(1, int(round(radius_m / (self.cell * M_PER_DEG_LAT))))
            rx = max(1, int(round(radius_m / (self.cell * M_PER_DEG_LAT * math.cos(math.radians(lat))))))
            win = arr[max(r - ry, 0) : r + ry + 1, max(c - rx, 0) : c + rx + 1]
            out[i] = float(win.mean()) / (BLOCK * BLOCK) if win.size else 0.0
        return out
