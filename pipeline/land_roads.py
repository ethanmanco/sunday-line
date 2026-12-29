"""Dirt roads on public land that a map calls tracks (plan 175).

    python -m pipeline.land_roads fetch

OpenStreetMap's "track" covers everything from Death Valley's Titus Canyon Road
to hiking trails, gated fire roads and ruts through a field, so tracks are left
out. A named one gets in only where the agency that keeps it, or the map's own
tags, say the public drives it:

  National forests  the Forest Service rates each of its roads. Level 3 and up are kept
                    "suitable for passenger cars"; level 2 is "high clearance vehicles".
  National parks    the track is one of the park's own public roads: it has a park road
                    number, is a public road in the Park Service's file, is tagged open to
                    cars, or is on the list in scoring.toml (checked on the park's page).

A track the map or the park calls four-wheel-drive only stays out everywhere, and so
does a paved one. The same records mark roads that need high clearance, tracks or not.

The Park Service's file has a "high clearance" field, but it says No on roads the same
file calls 4WD, so it isn't used. Both agencies' data are public domain.
"""
from __future__ import annotations

import argparse
import functools
import gzip
import json
import re
from collections import Counter

import numpy as np
import shapely
from shapely.strtree import STRtree

from .arcgis import layer
from .config import DATA_DIR
from .files import replace_when_done
from .net import use_system_certs
from .score_parts import same_way

FOREST_URL = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RoadBasic_01/MapServer/0"
PARK_ROADS_URL = "https://mapservices.nps.gov/arcgis/rest/services/NationalDatasets/NPS_Public_Roads_Geographic/MapServer/0"
PARKS_URL = ("https://services1.arcgis.com/fBc8EJBxQRMcHlei/arcgis/rest/services/"
             "NPS_Land_Resources_Division_Boundary_and_Tract_Data_Service/FeatureServer/2")
KINDS = ("forest", "park_roads", "parks")

MATCH_M = 25.0    # both agencies draw their lines a little off the map's
MOST = 0.6        # of a way's length has to match
PASSENGER = 3     # the lowest level the Forest Service keeps for passenger cars
PUBLIC_CLASSES = {"Primary", "Secondary", "Local"}   # not 4WD, Service, Private, Parking Lot Road or Unknown

# Island parks where visitors can't bring a car: Channel Islands, Cumberland Island, Isle Royale, Apostle Islands.
NO_CARS = {"CHIS", "CUIS", "ISRO", "APIS"}

FOUR_WHEEL = {"horrible", "very_horrible", "impassable"}
YES = {"yes", "designated", "permissive", "public"}
# On a tag that lets everyone in, these are walked or belong to a utility.
NOT_A_DRIVE = re.compile(r"\b(trail|fire ?road|motorway|truck|power|powerline|pole|pipeline|gas|edison|aqueduct|canal|levee|railroad|railway|spurs?)\b", re.I)


def path(kind: str):
    return DATA_DIR / "raw" / "land_roads" / f"{kind}.json.gz"


# ---------- what the map says ---------------------------------------------------

def four_wheel(tags: dict) -> bool:
    return tags.get("4wd_only") in ("yes", "recommended") or tags.get("smoothness") in FOUR_WHEEL or tags.get("tracktype") == "grade5"


def high_clearance(tags: dict) -> bool:
    return four_wheel(tags) or tags.get("smoothness") == "very_bad" or tags.get("tracktype") == "grade4"


def tagged_open(tags: dict) -> bool:
    """Whether the map says cars may drive it. A bare access=yes is often about
    people on foot, so it counts only where someone also rated the surface."""
    if any(tags.get(k) in YES for k in ("motor_vehicle", "motorcar", "vehicle")):
        return True
    rated = tags.get("tracktype") or tags.get("smoothness")
    return bool(tags.get("access") in YES and rated and not NOT_A_DRIVE.search(tags.get("name", "")))


# ---------- what the agencies say -----------------------------------------------

def _load(kind: str) -> list:
    if not path(kind).exists():
        raise FileNotFoundError(f"{path(kind)} is missing: python -m pipeline.land_roads fetch")
    return json.loads(gzip.decompress(path(kind).read_bytes()))


def _area(rings: list):
    """One shape from an ArcGIS polygon's rings; a ring inside another is a hole."""
    polys = [shapely.make_valid(shapely.Polygon(r)) for r in rings if len(r) >= 4]
    return functools.reduce(shapely.symmetric_difference, polys) if polys else None


class LandRoads:
    """The agencies' roads and the parks in one region, projected with `fwd`."""

    def __init__(self, bbox, fwd, listed: dict[str, list[str]] | None = None):
        w, s, e, n = bbox
        self.listed = {(code, name) for code, names in (listed or {}).items() for name in names}

        def near(coords):
            a = np.asarray(coords, float)
            return a[:, 0].max() >= w and a[:, 0].min() <= e and a[:, 1].max() >= s and a[:, 1].min() <= n

        def index(rows):
            rows = [r for r in rows if near(r[-1])]
            lines = np.array([shapely.LineString(np.column_stack(fwd.transform(*np.asarray(r[-1], float).T))) for r in rows], dtype=object)
            return [(r[0], r[1]) for r in rows], lines, STRtree(lines) if len(lines) else None

        # What each line says: (level or class, 1 when the agency calls it paved).
        self.levels, self.forest_lines, self.forest = index(_load("forest"))
        self.classes, self.park_lines, self.park_roads = index(_load("park_roads"))
        self.parks = []  # (code, name, area in degrees)
        for code, name, rings in _load("parks"):
            if any(near(r) for r in rings) and (area := _area(rings)) is not None:
                shapely.prepare(area)
                self.parks.append((code, name, area))
        print(f"  public land roads: {len(self.levels)} Forest Service, {len(self.classes)} Park Service, {len(self.parks)} parks")

    def park_at(self, lon: float, lat: float) -> tuple[str, str] | None:
        p = shapely.Point(lon, lat)
        return next(((code, name) for code, name, area in self.parks if area.intersects(p)), None)

    def _shares(self, tree, lines, values, pxy, seg_len) -> Counter:
        out = Counter()
        if tree is not None:
            for j, L in zip(same_way(lines, tree, pxy, MATCH_M), seg_len):
                if j is not None:
                    out[values[j]] += float(L)
        total = max(float(np.sum(seg_len)), 1e-9)
        return Counter({k: v / total for k, v in out.items()})

    def forest_shares(self, pxy, seg_len) -> Counter:
        """Forest Service level -> share of the road's length."""
        out = Counter()
        for (level, _), v in self._shares(self.forest, self.forest_lines, self.levels, pxy, seg_len).items():
            out[level] += v
        return out

    def why(self, tags: dict, lonlat: np.ndarray, pxy: np.ndarray) -> str | None:
        """Who says the public drives this track in an ordinary car or, in a park,
        one with some clearance: "forest", "park", or None to leave it out."""
        if four_wheel(tags):
            return None
        seg_len = np.hypot(*np.diff(pxy, axis=0).T)
        park = self.park_at(*lonlat[len(lonlat) // 2])
        if park is None:
            said = self._shares(self.forest, self.forest_lines, self.levels, pxy, seg_len)
            kept = sum(v for (level, paved), v in said.items() if level >= PASSENGER and not paved)
            return "forest" if kept >= MOST and not high_clearance(tags) else None
        if park[0] in NO_CARS:
            return None
        if (park[0], tags.get("name")) in self.listed:
            return "park"
        said = self._shares(self.park_roads, self.park_lines, self.classes, pxy, seg_len)
        public = sum(v for (kind, paved), v in said.items() if kind in PUBLIC_CLASSES and not paved)
        if sum(said.values()) >= MOST:
            return "park" if public >= MOST else None
        return "park" if tags.get("ref:US:NPS") or tagged_open(tags) else None


def admit(osm, land: LandRoads, proj, paved_values) -> Counter:
    """Moves the tracks that qualify in with the other roads. Returns how many, by who says so."""
    got = Counter()
    for wid in sorted(osm.tracks):
        way = osm.tracks[wid]
        if wid in osm.ways or way["tags"].get("surface") in paved_values:
            continue
        why = land.why(way["tags"], way["lonlat"], proj(way["lonlat"]))
        if why:
            tagged = "surface" in way["tags"]
            osm.ways[wid] = {**way, "tags": {"surface": "unpaved", **way["tags"]}, "surface_from_agency": not tagged}
            got[why] += 1
    return got


# ---------- downloads -----------------------------------------------------------

def _points(line: list) -> list:
    return [[round(c[0], 5), round(c[1], 5)] for c in line]


def _rows(records: list[dict], value, paved) -> list:
    """[level or class, 1 when paved, points] for each line."""
    return [[v, int(paved(f["attributes"])), _points(p)] for f in records if (v := value(f["attributes"])) is not None
            for p in (f.get("geometry") or {}).get("paths", []) if len(p) >= 2]


def forest_level(a: dict) -> int | None:
    m = re.match(r"([1-5])\b", str(a.get("oper_maint_level") or ""))
    return int(m[1]) if m else None


def park_class(a: dict) -> str | None:
    return None if a.get("RDSTATUS") == "Decommissioned" else a.get("RDCLASS") or "Unknown"


def forest_paved(a: dict) -> bool:
    return str(a.get("surface_type") or "").split(" ")[0] in ("AC", "BST", "P", "PCC")


def park_paved(a: dict) -> bool:
    return a.get("RDSURFACE") in ("Asphalt", "Concrete", "Other Paved", "Brick/Pavers", "Cobblestone")


def fetch(kind: str) -> None:
    use_system_certs()
    thin = {"maxAllowableOffset": 0.00003, "geometryPrecision": 5}
    if kind == "forest":
        out = _rows(layer(FOREST_URL, ["oper_maint_level", "surface_type"], **thin), forest_level, forest_paved)
    elif kind == "park_roads":
        out = _rows(layer(PARK_ROADS_URL, ["RDCLASS", "RDSTATUS", "RDSURFACE"], **thin), park_class, park_paved)
    else:
        got = layer(PARKS_URL, ["UNIT_CODE", "UNIT_NAME"], maxAllowableOffset=0.0002, geometryPrecision=5)
        out = [[f["attributes"]["UNIT_CODE"], f["attributes"]["UNIT_NAME"], [_points(r) for r in f["geometry"]["rings"]]]
               for f in got if (f.get("geometry") or {}).get("rings")]
    if not out:
        raise RuntimeError(f"{kind}: nothing came down; the saved copy is unchanged")
    dest = path(kind)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with replace_when_done(dest, "wb") as f:
        f.write(gzip.compress(json.dumps(out).encode(), mtime=0))
    print(f"{kind}: {len(out)} saved")


def fetch_missing(states: list[str]) -> None:
    for kind in KINDS:
        if not path(kind).exists():
            fetch(kind)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["fetch"])
    ap.add_argument("--kind", choices=KINDS)
    a = ap.parse_args()
    for one in [a.kind] if a.kind else KINDS:
        fetch(one)
