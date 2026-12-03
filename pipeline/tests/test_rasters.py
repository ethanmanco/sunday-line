import math

from pipeline.fetch import dem_tile_names, worldcover_tile_names
from pipeline.rasters import dem_file_name, dem_tile_at, worldcover_file_name


def _old_dem_names(bbox):
    """fetch.dem_tile_names before pipeline/rasters.py, kept to compare against."""
    w, s, e, n = bbox
    names = []
    for top in range(math.floor(s) + 1, math.ceil(n) + 1):
        for left in range(math.floor(w), math.ceil(e)):
            ns = f"n{top:02d}" if top >= 0 else f"s{-top:02d}"
            ew = f"w{-left:03d}" if left < 0 else f"e{left:03d}"
            names.append(ns + ew)
    return names


def _old_worldcover_names(bbox):
    """fetch.worldcover_tile_names before pipeline/rasters.py."""
    w, s, e, n = bbox
    names = []
    for lat in range(math.floor(s / 3) * 3, math.ceil(n / 3) * 3, 3):
        for lon in range(math.floor(w / 3) * 3, math.ceil(e / 3) * 3, 3):
            ns = f"N{lat:02d}" if lat >= 0 else f"S{-lat:02d}"
            ew = f"E{lon:03d}" if lon >= 0 else f"W{-lon:03d}"
            names.append(ns + ew)
    return names


def test_tile_names_known():
    assert dem_tile_names((-94.5, 32.2, -93.1, 33.4)) == ["n33w095", "n33w094", "n34w095", "n34w094"]
    assert dem_tile_names((-0.5, -0.5, 0.5, 0.5)) == ["n00w001", "n00e000", "n01w001", "n01e000"]
    assert worldcover_tile_names((-94.5, 32.2, -93.1, 33.4)) == ["N30W096", "N33W096"]
    assert worldcover_tile_names((-0.5, -0.5, 0.5, 0.5)) == ["S03W003", "S03E000", "N00W003", "N00E000"]
    assert dem_file_name("n33w094") == "USGS_1_n33w094.tif"
    assert worldcover_file_name("N33W096") == "ESA_WorldCover_10m_2021_v200_N33W096_Map.tif"


def test_tile_names_match_old_code_everywhere():
    world = (-180.0, -90.0, 180.0, 90.0)
    assert dem_tile_names(world) == _old_dem_names(world)
    assert worldcover_tile_names(world) == _old_worldcover_names(world)


def test_dem_tile_at_matches_old_readers():
    # dem.Dem._tile and scenic.DemTiles.tile named the tile holding a point this way.
    for lon, lat in [(-93.7, 32.5), (0.0, 0.0), (-0.1, -0.1), (151.2, -33.9), (-180.0, 89.9), (179.99, -89.99)]:
        top, left = math.floor(lat) + 1, math.floor(lon)
        old = (f"n{top:02d}" if top >= 0 else f"s{-top:02d}") + (f"w{-left:03d}" if left < 0 else f"e{left:03d}")
        assert dem_tile_at(lon, lat) == old
