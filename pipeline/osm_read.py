"""Read OpenStreetMap extracts and keep what road scoring needs.

Everything is clipped to the region's bounding box while reading, and objects
that appear in more than one state extract are de-duplicated by id.
"""
from __future__ import annotations

import gc
import os
import re
import time
from array import array
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import osmium
import shapely

from .score_parts import road_rank

# Roads that can become candidates (11.33: every public road type, city
# streets and interstates included). Ramps are left out; tracks are dirt.
# Service roads only when they carry a name: unnamed ones are driveways and
# parking aisles, which can never be candidates (require_name) and would only
# use memory.
ELIGIBLE = {
    "motorway", "trunk", "primary", "secondary", "tertiary", "unclassified",
    "residential", "living_street", "service",
}

# Roads that count as an interruption where they meet a candidate.
# Service roads (driveways, parking aisles) and tracks are left out on purpose.
DRIVABLE = {
    "motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street",
    "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link",
}

NO_ACCESS = {"private", "no"}

# Tracks are read apart from the roads: land_roads.py lets in the ones a forest or
# park keeps for the public (plan 175). These say who may drive them.
TRACK_ACCESS = ("access", "vehicle", "motor_vehicle", "motorcar")
TRACK_CLOSED = NO_ACCESS | {"permit", "customers", "forestry", "agricultural", "official", "military", "delivery"}
TRACK_TAGS = (*TRACK_ACCESS, "ref:US:NPS")

KEEP_TAGS = (
    "name", "ref", "surface", "maxspeed", "source:maxspeed", "lanes",
    "bridge", "tunnel", "scenic", "oneway", "junction",
    "alt_name", "loc_name", "old_name",  # other names, for the search (plan 177)
    "smoothness", "tracktype", "4wd_only",  # whether it needs high clearance (plan 175)
)

SIGNAL_KINDS = {
    ("highway", "stop"): "stop",
    ("highway", "traffic_signals"): "signals",
    ("highway", "give_way"): "yield",
    ("railway", "level_crossing"): "rail",
}

PLACE_KINDS = {"city", "town", "village", "hamlet"}


def scenery_kind(tags) -> str | None:
    lu = tags.get("landuse")
    nat = tags.get("natural")
    if lu == "forest" or nat == "wood":
        return "forest"
    if nat in ("water", "bay") or lu == "reservoir" or tags.get("waterway") == "riverbank":
        return "water"
    if nat == "wetland":
        return "wetland"
    if (
        tags.get("boundary") in ("protected_area", "national_park")
        or tags.get("leisure") == "nature_reserve"
    ):
        return "protected"
    return None


OFFROAD_WORDS = re.compile(r"(orv|ohv|off[- ]?road|motocross|mx|atv|dirt bike|raceway|speedway|motorsports?|mud ?park|4x4)", re.I)
OFFROAD_SPORTS = {"motocross", "4wd", "offroad", "atv", "motor", "karting", "enduro", "dirt_bike", "trial"}


def venue_kind(tags) -> str | None:
    """Areas a public-road driver should know about: off-road parks, military bases, parks, fee areas, neighborhoods."""
    name = tags.get("name", "")
    if tags.get("landuse") == "military":
        return "military"  # bases are closed to the public (plan 64: two of Alaska's top five were on one)
    sport = set(tags.get("sport", "").split(";"))
    if sport & OFFROAD_SPORTS or (name and OFFROAD_WORDS.search(name)) or tags.get("leisure") == "track":
        return "offroad"
    if tags.get("fee") == "yes":
        return "fee"
    if tags.get("leisure") in ("park", "recreation_ground") or tags.get("landuse") == "recreation_ground":
        return "park"
    if tags.get("boundary") == "protected_area" and "park" in name.lower():
        return "park"
    if tags.get("landuse") == "residential":
        return "residential"
    return None


def _polygon_from_lines(lines):
    if not lines:
        return None
    merged = shapely.line_merge(shapely.union_all(lines))
    polys = shapely.get_parts(shapely.polygonize(shapely.get_parts(merged)))
    if len(polys) == 0:
        return None
    return shapely.union_all(polys)


@dataclass
class OsmData:
    ways: dict = field(default_factory=dict)          # id -> dict(nodes, lonlat, tags, highway)
    tracks: dict = field(default_factory=dict)        # named tracks, in the same shape as ways
    drivable_refs: array = field(default_factory=lambda: array("q"))
    drivable_rank: array = field(default_factory=lambda: array("b"))  # road size per drivable_refs entry (plan 14.4)
    signals: dict = field(default_factory=dict)       # node id -> (kind, tags)
    places: dict = field(default_factory=dict)        # node id -> (name, kind, lon, lat)
    scenery: dict = field(default_factory=dict)       # (kind, area id) -> shapely geom (lon/lat)
    rivers: dict = field(default_factory=dict)        # way id -> shapely LineString
    byway_members: set = field(default_factory=set)   # way ids in scenic byway routes
    byway_names: dict = field(default_factory=dict)   # way id -> route name
    states: dict = field(default_factory=dict)        # state name -> shapely geom (lon/lat)
    venues: dict = field(default_factory=dict)        # (kind, area id) -> (shapely geom, name)
    building_lon: array = field(default_factory=lambda: array("d"))
    building_lat: array = field(default_factory=lambda: array("d"))
    service_refs: array = field(default_factory=lambda: array("q"))  # nodes where service roads (driveways) attach


def read_extracts(paths: list[Path], bbox, tmp_dir: Path, states=()) -> OsmData:
    w, s, e, n = bbox
    pad = 0.2  # first-node prefilter margin, degrees
    box = shapely.box(w, s, e, n)
    data = OsmData()
    seen_drivable: set[int] = set()
    seen_buildings: set[int] = set()
    wkb = osmium.geom.WKBFactory()
    tmp_dir.mkdir(parents=True, exist_ok=True)
    boundary_rels: dict[int, tuple] = {}
    rels_in_file: dict[Path, list[int]] = {}

    def inside(lon, lat):
        return w <= lon <= e and s <= lat <= n

    for path in paths:
        t0 = time.time()
        cache = tmp_dir / f"{path.stem}.{os.getpid()}.nodecache"
        for old in tmp_dir.glob(f"{path.stem}.*.nodecache"):
            try:
                old.unlink()
            except PermissionError:
                pass
        fp = (
            osmium.FileProcessor(str(path))
            .with_locations(f"sparse_file_array,{cache}")
            .with_areas(osmium.filter.KeyFilter("landuse", "natural", "boundary", "leisure", "waterway", "sport", "fee"))
            .with_filter(
                osmium.filter.KeyFilter(
                    "highway", "landuse", "natural", "waterway", "boundary",
                    "leisure", "railway", "route", "place", "building", "sport", "fee",
                )
            )
        )
        counts = {"ways": 0, "areas": 0, "nodes": 0}
        for obj in fp:
            if obj.is_node():
                tags = obj.tags
                loc = obj.location
                if not loc.valid() or not inside(loc.lon, loc.lat):
                    continue
                for (k, v), kind in SIGNAL_KINDS.items():
                    if tags.get(k) == v:
                        data.signals[obj.id] = (kind, {"stop": tags.get("stop", "")})
                        counts["nodes"] += 1
                        break
                place = tags.get("place")
                if place in PLACE_KINDS and "name" in tags:
                    data.places[obj.id] = (tags["name"].split(";")[0].strip(), place, loc.lon, loc.lat)

            elif obj.is_way():
                tags = obj.tags
                hw = tags.get("highway")
                if "building" in tags:
                    nodes = obj.nodes
                    loc = nodes[0].location
                    if loc.valid() and inside(loc.lon, loc.lat) and obj.id not in seen_buildings:
                        seen_buildings.add(obj.id)
                        data.building_lon.append(loc.lon)
                        data.building_lat.append(loc.lat)
                    continue
                if hw == "service":
                    nodes = obj.nodes
                    first, last = nodes[0], nodes[len(nodes) - 1]
                    if first.location.valid() and inside(first.location.lon, first.location.lat):
                        data.service_refs.append(first.ref)
                        data.service_refs.append(last.ref)
                    if "name" not in tags and "ref" not in tags:
                        continue
                is_track = hw == "track" and ("name" in tags or "ref" in tags) and not any(tags.get(k) in TRACK_CLOSED for k in TRACK_ACCESS)
                if hw in DRIVABLE or hw in ELIGIBLE or is_track:
                    nodes = obj.nodes
                    first = nodes[0].location
                    if not first.valid() or not (
                        w - pad <= first.lon <= e + pad and s - pad <= first.lat <= n + pad
                    ):
                        continue
                    refs = []
                    coords = []
                    for nd in nodes:
                        loc = nd.location
                        if loc.valid():
                            refs.append(nd.ref)
                            coords.append((loc.lon, loc.lat))
                    if len(refs) < 2 or not any(inside(x, y) for x, y in coords):
                        continue
                    if hw in DRIVABLE and obj.id not in seen_drivable:
                        seen_drivable.add(obj.id)
                        data.drivable_refs.extend(refs)
                        data.drivable_refs.extend(refs[1:-1])  # interior nodes count twice
                        data.drivable_rank.extend([road_rank(hw)] * (2 * len(refs) - 2))
                    if (
                        hw in ELIGIBLE
                        and tags.get("access") not in NO_ACCESS
                        and tags.get("area") != "yes"
                        and obj.id not in data.ways
                    ):
                        data.ways[obj.id] = {
                            "highway": hw,
                            "nodes": np.array(refs, dtype=np.int64),
                            "lonlat": np.array(coords, dtype=np.float64),
                            "tags": {k: tags[k] for k in KEEP_TAGS if k in tags},
                        }
                        counts["ways"] += 1
                    elif is_track and tags.get("area") != "yes" and obj.id not in data.tracks:
                        data.tracks[obj.id] = {
                            "highway": hw,
                            "nodes": np.array(refs, dtype=np.int64),
                            "lonlat": np.array(coords, dtype=np.float64),
                            "tags": {k: tags[k] for k in (*KEEP_TAGS, *TRACK_TAGS) if k in tags},
                        }
                elif tags.get("waterway") == "river" and obj.id not in data.rivers:
                    coords = [
                        (nd.location.lon, nd.location.lat)
                        for nd in obj.nodes
                        if nd.location.valid()
                    ]
                    if len(coords) >= 2:
                        line = shapely.LineString(coords)
                        if line.intersects(box):
                            data.rivers[obj.id] = line

            elif obj.is_relation():
                tags = obj.tags
                is_state = (
                    tags.get("boundary") == "administrative"
                    and tags.get("admin_level") == "4"
                    and tags.get("name") in states
                )
                if (
                    tags.get("type") == "boundary"
                    and (is_state or scenery_kind(tags) == "protected")
                    # A state's border spans several extracts; try each one.
                    and (is_state or obj.id not in boundary_rels)
                ):
                    # The area builder only handles type=multipolygon; national
                    # forests and states are type=boundary, so build these ourselves.
                    outer = [m.ref for m in obj.members if m.type == "w" and m.role != "inner"]
                    inner = [m.ref for m in obj.members if m.type == "w" and m.role == "inner"]
                    kind = "state" if is_state else "protected"
                    boundary_rels[obj.id] = (kind, tags.get("name", ""), outer, inner)
                    rels_in_file.setdefault(path, []).append(obj.id)
                elif tags.get("type") == "route" and tags.get("route") == "road":
                    label = " ".join(
                        tags.get(k, "") for k in ("name", "network", "description")
                    ).lower()
                    if "scenic" in label or "byway" in label:
                        name = tags.get("name", "Scenic byway")
                        for m in obj.members:
                            if m.type == "w":
                                data.byway_members.add(m.ref)
                                data.byway_names.setdefault(m.ref, name)

            elif obj.is_area():
                tags = obj.tags
                if "building" in tags:
                    continue
                vkind = venue_kind(tags)
                if vkind and (vkind, obj.id) not in data.venues:
                    try:
                        vgeom = shapely.from_wkb(wkb.create_multipolygon(obj))
                        if vgeom.intersects(box):
                            data.venues[(vkind, obj.id)] = (vgeom, tags.get("name", ""))
                    except Exception:
                        pass
                kind = scenery_kind(tags)
                if kind is None:
                    continue
                key = (kind, obj.id)
                if key in data.scenery:
                    continue
                try:
                    geom = shapely.from_wkb(wkb.create_multipolygon(obj))
                except Exception:
                    continue
                if geom.intersects(box):
                    data.scenery[key] = geom
                    counts["areas"] += 1
        # Release the reader so Windows lets go of the node cache file.
        del fp
        obj = None
        gc.collect()
        try:
            cache.unlink(missing_ok=True)
        except PermissionError:
            pass  # removed on the next run
        print(
            f"read {path.name}: {counts['ways']} candidate ways, {counts['areas']} scenery areas, "
            f"{counts['nodes']} signs/signals ({time.time() - t0:.0f}s)"
        )

    # Second pass: geometry for protected areas mapped as type=boundary relations.
    for path, rel_ids in rels_in_file.items():
        t0 = time.time()
        want = set()
        for rid in rel_ids:
            _, _, outer, inner = boundary_rels[rid]
            want.update(outer)
            want.update(inner)
        lines = {}
        cache = tmp_dir / f"{path.stem}.{os.getpid()}.b.nodecache"
        fp = (
            osmium.FileProcessor(str(path), osmium.osm.NODE | osmium.osm.WAY)
            .with_locations(f"sparse_file_array,{cache}")
            .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
            .with_filter(osmium.filter.IdFilter(want))
        )
        for obj in fp:
            coords = [(nd.location.lon, nd.location.lat) for nd in obj.nodes if nd.location.valid()]
            if len(coords) >= 2:
                lines[obj.id] = shapely.LineString(coords)
        del fp
        obj = None
        gc.collect()
        try:
            cache.unlink(missing_ok=True)
        except PermissionError:
            pass
        built = 0
        for rid in rel_ids:
            kind, name, outer, inner = boundary_rels[rid]
            geom = _polygon_from_lines([lines[i] for i in outer if i in lines])
            holes = _polygon_from_lines([lines[i] for i in inner if i in lines])
            if geom is None:
                continue
            if holes is not None:
                geom = geom.difference(holes)
            if not geom.intersects(box):
                continue
            if kind == "state":
                # Keep the most complete outline found across the extracts.
                if name not in data.states or geom.area > data.states[name].area:
                    data.states[name] = geom
            else:
                data.scenery[("protected", rid * 2 + 1)] = geom
            built += 1
        print(f"boundaries from {path.name}: {built} of {len(rel_ids)} built ({time.time() - t0:.0f}s)")

    # Scenic tag on ways counts like a byway.
    for wid, way in data.ways.items():
        if way["tags"].get("scenic") == "yes":
            data.byway_members.add(wid)
    return data
