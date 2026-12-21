"""Alaska (plan 64): its pinned box, and land-cover grids kept on disk."""
from __future__ import annotations

import tomllib

import numpy as np
import rasterio
from rasterio.transform import from_origin

from pipeline import config, states
from pipeline.config import REGIONS_DIR
from pipeline.landcover import Landcover
from pipeline.rasters import TREE, WATER, WORLDCOVER_PIX, worldcover_file_name


def test_alaska_box_is_pinned_and_stops_at_the_border():
    box = states.FIXED_BBOX["ak"]
    assert states.STATES["Alaska"][1] == box
    toml = tomllib.loads((REGIONS_DIR / "states" / "ak.toml").read_text(encoding="utf-8"))
    assert tuple(toml["bbox"]) == box
    assert box[2] == -141.0  # the 141st meridian is the Yukon border; nothing east of it


def test_alaska_is_in_the_rebuild_order():
    import sys

    sys.path.insert(0, str(config.REPO / "scripts"))
    from run_states import ORDER

    assert "ak" in ORDER and len(ORDER) == len(set(ORDER)) == 51  # 50 states and DC


def _tile(tmp_path):
    rng = np.random.default_rng(64)
    arr = rng.choice([TREE, WATER, 30], size=(120, 120)).astype(np.uint8)
    path = tmp_path / worldcover_file_name("N61W150")
    with rasterio.open(path, "w", driver="GTiff", width=120, height=120, count=1, dtype="uint8",
                       crs="EPSG:4326", transform=from_origin(-150.0, 61.01, WORLDCOVER_PIX, WORLDCOVER_PIX)) as ds:
        ds.write(arr, 1)
    return tmp_path


def test_land_cover_on_disk_matches_memory(tmp_path, monkeypatch):
    (tmp_path / "tiles").mkdir()
    tiles = _tile(tmp_path / "tiles")
    bbox = (-150.0, 61.0, -149.99, 61.01)
    monkeypatch.delenv("SUNDAY_LINE_LANDCOVER_ON_DISK", raising=False)
    mem = Landcover(tiles, bbox)
    monkeypatch.setenv("SUNDAY_LINE_LANDCOVER_ON_DISK", "1")
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "data")
    disk = Landcover(tiles, bbox)
    assert isinstance(disk.tree, np.memmap) and (tmp_path / "data" / "tmp" / "landcover_tree.u8").exists()
    pts = np.array([[-149.995, 61.005], [-149.999, 61.009]])
    for layer in ("tree", "water", "wetland", "built"):
        assert np.array_equal(getattr(mem, layer), getattr(disk, layer))
        assert np.allclose(mem.window_means(pts, 100, layer), disk.window_means(pts, 100, layer))
    assert mem.tree.sum() > 0


def test_military_bases_are_a_venue():
    from pipeline.osm_read import venue_kind

    assert venue_kind({"landuse": "military", "name": "Joint Base Elmendorf-Richardson"}) == "military"
    assert venue_kind({"landuse": "residential"}) == "residential"
