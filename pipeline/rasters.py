"""Tile names and class codes for the public rasters the pipeline reads.

- USGS 3DEP 1 arc-second elevation: 1 x 1 degree tiles named by their
  north-west corner, e.g. n33w094 in USGS_1_n33w094.tif.
- ESA WorldCover 10 m (2021): 3 x 3 degree tiles named by their south-west
  corner, e.g. N33W096 in ESA_WorldCover_10m_2021_v200_N33W096_Map.tif.

Only names live here; how each reader caches tiles stays with the reader.
"""
from __future__ import annotations

import math

# ESA WorldCover classes.
TREE, SHRUB, GRASS, CROP, BUILT, BARE, SNOW, WATER, WETLAND, MANGROVE, MOSS = 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100
WORLDCOVER_PIX = 1 / 12000   # WorldCover pixel size, degrees
WORLDCOVER_GLOB = "ESA_WorldCover_10m_2021_v200_*_Map.tif"


def dem_tile_name(top: int, left: int) -> str:
    """The USGS tile whose north-west corner is (left, top), e.g. n33w094."""
    return (f"n{top:02d}" if top >= 0 else f"s{-top:02d}") + (f"w{-left:03d}" if left < 0 else f"e{left:03d}")


def dem_tile_at(lon: float, lat: float) -> str:
    """The USGS tile holding the point."""
    return dem_tile_name(math.floor(lat) + 1, math.floor(lon))


def dem_file_name(name: str) -> str:
    return f"USGS_1_{name}.tif"


def worldcover_tile_name(lat: int, lon: int) -> str:
    """The WorldCover tile whose south-west corner is (lon, lat), e.g. N33W096."""
    return (f"N{lat:02d}" if lat >= 0 else f"S{-lat:02d}") + (f"E{lon:03d}" if lon >= 0 else f"W{-lon:03d}")


def worldcover_file_name(name: str) -> str:
    return f"ESA_WorldCover_10m_2021_v200_{name}_Map.tif"
