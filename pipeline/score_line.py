"""Score one road line on request (docs/plan.md 11.27).

    python -m pipeline.score_line "<encoded polyline>"

For roads people draw or pick off the map that aren't in the scored data.
Everything is fetched for just that road's corridor, from public sources:

- OpenStreetMap (Overpass API): road class, posted limits, surface, lanes,
  stop signs, signals, rail crossings, side roads, woods and water nearby.
- Federal road data (HPMS 2024, geo.dot.gov): who maintains it, pavement
  roughness, traffic, unpaved sections, and posted limits FHWA has.
- Elevation (public Terrarium terrain tiles): climb and descent.

Then the pipeline's own formulas: the same drive model for Twisty and Speed,
and the same Pavement, Flow, Elevation, Quiet, and Overall. Scenery is a rough
version (map data instead of satellite land cover); the result says so.
Speeds from the drive model are a scoring tool only and are never returned.
"""
from __future__ import annotations

import io
import json
import math
import re
import sys
import urllib.parse
from collections import Counter

import numpy as np
import shapely
from pyproj import Transformer
from shapely.strtree import STRtree

from . import drive, geometry as g, hpms, polyline, rules
from .build import (
    CITY_CLASSES, OWNER_GROUP, curve_limit, default_limit, is_numbered, overall_score, parse_maxspeed, quiet_score, resample, state_route_ref,
    surface_score, utm_epsg,
)
from .config import STATE_CODES, load_region, load_scoring
from .net import SCORER_USER_AGENT, get_with_retry
from .pavement import pavement_score
from .score_parts import (MOSTLY, elevation_score, estimated_limit, fhwa_limit, junction_weight, quiet_from_traffic, road_rank,
                          smoothed_climb, stop_counts)
from .units import FT_PER_M, KM_PER_MILE

USER_AGENT = SCORER_USER_AGENT
OVERPASS = "https://overpass-api.de/api/interpreter"
TERRAIN = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
# USGS 3D Elevation Program, the same bare-earth data the pipeline uses.
USGS_SAMPLES = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples"
ROAD_CLASSES = ("motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
                "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link",
                "living_street", "service", "road", "track")
MATCH_M = 25        # a line point belongs to the nearest OSM road this close
NODE_M = 15         # stop signs, signals, and crossings this close count
MAX_KM = 120        # longer lines are too much for one request


class ServiceDown(ConnectionError):
    """A public data service didn't answer. The road waits for a retry rather
    than being scored without that data (a flat road, or estimated limits)."""


def _get(url: str, data: bytes | None = None, timeout: int = 120) -> bytes:
    try:
        return get_with_retry(url, data=data, tries=4, wait=lambda a: 5 * (a + 1), timeout=timeout,
                              user_agent=USER_AGENT)
    except Exception as e:  # noqa: BLE001 - network: retried 4 times, then give up
        raise RuntimeError(f"fetch failed: {url[:80]} ({e})") from e


def overpass(query: str) -> dict:
    return json.loads(_get(OVERPASS, urllib.parse.urlencode({"data": query}).encode()))


# ---------- elevation ----------------------------------------------------------

def _tile(lon: float, lat: float, z: int) -> tuple[float, float]:
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def usgs_elevations(lonlat: np.ndarray) -> np.ndarray | None:
    """Bare-earth meters above sea level at each point (USGS 3DEP), in batches."""
    out = np.full(len(lonlat), np.nan)
    for start in range(0, len(lonlat), 400):
        chunk = lonlat[start:start + 400]
        geom = {"points": [[round(float(a), 6), round(float(b), 6)] for a, b in chunk], "spatialReference": {"wkid": 4326}}
        q = dict(geometry=json.dumps(geom), geometryType="esriGeometryMultipoint", returnFirstValueOnly="true",
                 interpolation="RSP_BilinearInterpolation", f="json")
        try:
            d = json.loads(_get(USGS_SAMPLES, urllib.parse.urlencode(q).encode(), timeout=90))
        except (RuntimeError, ValueError):
            return None
        for smp in d.get("samples", []):
            try:
                out[start + int(smp["locationId"])] = float(smp["value"])
            except (KeyError, ValueError, TypeError):
                continue
    return out if np.isfinite(out).sum() >= 2 else None


def elevations(lonlat: np.ndarray, z: int = 13) -> np.ndarray | None:
    """Meters above sea level: USGS bare earth, or Terrarium tiles if USGS is down.
    Raises ServiceDown when both are down."""
    usgs = usgs_elevations(lonlat)
    if usgs is not None:
        return usgs
    return terrarium_elevations(lonlat, z)


def terrarium_elevations(lonlat: np.ndarray, z: int = 13) -> np.ndarray | None:
    """Meters above sea level at each point, from Terrarium tiles (about 15 m pixels at z13)."""
    from PIL import Image

    tiles: dict[tuple[int, int], np.ndarray] = {}
    out = np.full(len(lonlat), np.nan)
    for i, (lon, lat) in enumerate(lonlat):
        fx, fy = _tile(lon, lat, z)
        key = (int(fx), int(fy))
        if key not in tiles:
            try:
                png = _get(TERRAIN.format(z=z, x=key[0], y=key[1]), timeout=60)
                tiles[key] = np.asarray(Image.open(io.BytesIO(png)).convert("RGB"), dtype=np.float64)
            except RuntimeError as e:
                raise ServiceDown("elevation tiles didn't answer") from e
        px = tiles[key]
        h, w = px.shape[:2]
        cx = min(w - 1, int((fx - key[0]) * w))
        cy = min(h - 1, int((fy - key[1]) * h))
        r, gg, b = px[cy, cx]
        out[i] = r * 256 + gg + b / 256 - 32768
    return out


# ---------- federal road data ------------------------------------------------

def hpms_sections(state_code: str, bbox: tuple[float, float, float, float]) -> list[dict]:
    w, s, e, n = bbox
    q = dict(
        where="1=1", geometry=f"{w},{s},{e},{n}", geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326,
        spatialRel="esriSpatialRelIntersects", outFields=",".join(hpms.fields_for(state_code)), returnGeometry="true",
        geometryPrecision=6, resultRecordCount=2000, f="geojson",
    )
    url = hpms.SERVICE.format(st=state_code, year=hpms.YEAR) + "?" + urllib.parse.urlencode(q)
    try:
        d = json.loads(_get(url))
    except (RuntimeError, ValueError) as e:
        raise ServiceDown("federal road data didn't answer") from e
    return [f for f in d.get("features", []) if f.get("geometry")]


# ---------- scoring ----------------------------------------------------------

def score_line(encoded: str) -> dict:
    cfg = load_scoring()
    lonlat = np.array(polyline.decode(encoded), dtype=float)
    if len(lonlat) < 2:
        raise ValueError("line has fewer than 2 points")
    mid_lon, mid_lat = lonlat[len(lonlat) // 2]
    epsg = utm_epsg(mid_lon, mid_lat)
    fwd = Transformer.from_crs(4326, epsg, always_xy=True)
    inv = Transformer.from_crs(epsg, 4326, always_xy=True)
    x, y = fwd.transform(lonlat[:, 0], lonlat[:, 1])
    pxy = np.column_stack([x, y])
    seg = np.hypot(*np.diff(pxy, axis=0).T)
    keep = np.concatenate([[True], seg > 0.5])
    pxy = pxy[keep]
    pcum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(pxy, axis=0).T))])
    length = float(pcum[-1])
    if length < 500:
        raise ValueError("too short to score (under 500 m)")
    if length > MAX_KM * 1000:
        raise ValueError(f"too long to score (over {MAX_KM} km)")
    km = length / 1000

    # One Overpass request: roads, the nodes that interrupt them, scenery, and the state.
    pad = 0.004  # about 400 m
    w, s, e, n = lonlat[:, 0].min() - pad, lonlat[:, 1].min() - pad, lonlat[:, 0].max() + pad, lonlat[:, 1].max() + pad
    bb = f"{s},{w},{n},{e}"
    q = f"""[out:json][timeout:90];
(
  way["highway"~"^({'|'.join(ROAD_CLASSES)})$"]({bb});
  node["highway"~"^(traffic_signals|stop|give_way)$"]({bb});
  node["railway"="level_crossing"]({bb});
)->.roads;
.roads out geom tags;
(
  way["natural"~"^(wood|water|wetland)$"]({bb});
  way["landuse"="forest"]({bb});
  relation["natural"~"^(wood|water|wetland)$"]({bb});
  relation["landuse"="forest"]({bb});
);
out geom tags;
is_in({mid_lat},{mid_lon})->.a;
area.a["boundary"="administrative"]["admin_level"="4"];
out tags;"""
    osm = overpass(q)["elements"]

    def proj(coords):
        xs, ys = fwd.transform([c["lon"] for c in coords], [c["lat"] for c in coords])
        return np.column_stack([xs, ys])

    ways, nodes, scenery, state = [], [], [], None
    for el in osm:
        t = el.get("tags", {})
        if el["type"] == "area":
            state = t.get("name", state)
            continue
        if el["type"] == "node":
            kind = {"traffic_signals": "signals", "stop": "stop", "give_way": "yield"}.get(t.get("highway", ""))
            if t.get("railway") == "level_crossing":
                kind = "rail"
            if kind:
                xs, ys = fwd.transform([el["lon"]], [el["lat"]])
                nodes.append((kind, t, xs[0], ys[0]))
        elif el["type"] == "way" and "highway" in t and "geometry" in el:
            ways.append((el["id"], t, shapely.LineString(proj(el["geometry"]))))
        elif "geometry" in el or "members" in el:
            kind = "water" if t.get("natural") == "water" else "wetland" if t.get("natural") == "wetland" else "forest"
            parts = []
            if el["type"] == "way" and len(el.get("geometry", [])) >= 4:
                parts.append(el["geometry"])
            for m in el.get("members", []):
                if m.get("role") in ("outer", "") and len(m.get("geometry", [])) >= 4:
                    parts.append(m["geometry"])
            for p in parts:
                try:
                    poly = shapely.Polygon(proj(p))
                    if poly.is_valid and poly.area > 0:
                        scenery.append((kind, poly))
                except (ValueError, shapely.errors.GEOSException):
                    continue
    if not ways:
        raise ValueError("no mapped road found along this line")

    # Which OSM road each stretch of the line is on.
    d, sxy = resample(pxy, pcum, 20.0)
    tree = STRtree([w_[2] for w_ in ways])
    pts = shapely.points(sxy[:, 0], sxy[:, 1])
    idx = [tree.query_nearest(p, max_distance=MATCH_M) for p in pts]
    match = [int(i[0]) if len(i) else -1 for i in idx]
    on_road = np.array([m >= 0 for m in match])
    if on_road.mean() < 0.6:
        raise ValueError("most of this line isn't on a mapped road")
    tags_at = [ways[m][1] if m >= 0 else {} for m in match]
    class_at = [t.get("highway", "unclassified") for t in tags_at]
    main_class = Counter(c for c, ok in zip(class_at, on_road) if ok).most_common(1)[0][0]
    main_tags = Counter(json.dumps(t, sort_keys=True) for t, ok in zip(tags_at, on_road) if ok).most_common(1)[0][0]
    main_tags = json.loads(main_tags)

    # State and its rules.
    code = STATE_CODES.get(state or "", None)
    region = None
    if code:
        try:
            region = load_region(code.lower())
        except (FileNotFoundError, SystemExit):  # no region file: region_path exits, which would end the whole queue run
            region = None
    imperial = True
    sd = region.speed_defaults.get(state) if region else None

    # Federal road data along the line.
    hp = hpms_sections(code, (w, s, e, n)) if code else []
    hp_lines = []
    for f in hp:
        geom = f["geometry"]
        lines = geom["coordinates"] if geom["type"] == "MultiLineString" else [geom["coordinates"]]
        for ln in lines:
            if len(ln) >= 2:
                xs, ys = fwd.transform([c[0] for c in ln], [c[1] for c in ln])
                hp_lines.append((f["properties"], shapely.LineString(np.column_stack([xs, ys]))))
    hp_at: list[dict | None] = [None] * len(pts)
    if hp_lines:
        htree = STRtree([h[1] for h in hp_lines])
        for k, p in enumerate(pts):
            near = htree.query_nearest(p, max_distance=MATCH_M)
            if len(near):
                hp_at[k] = hp_lines[int(near[0])][0]

    # Speed limits along the line: OSM posted, then FHWA posted, then the state's rules.
    limits = np.zeros(len(pts))
    posted = np.zeros(len(pts), dtype=bool)
    src = Counter()
    guess: list[str | None] = [None] * len(pts)  # "state" or "local" where the limit is a guess (14.8)
    for k in range(len(pts)):
        sp = parse_maxspeed(tags_at[k].get("maxspeed"), imperial)
        hpl = (hp_at[k] or {}).get("speed_limit")
        if sp:
            limits[k], posted[k] = min(sp), True
            src["posted"] += 1
        elif fhwa_limit(hpl) is not None:
            limits[k], posted[k] = fhwa_limit(hpl), True
            src["posted"] += 1
        else:
            if region is not None:
                own = OWNER_GROUP.get(int(hp_at[k]["ownership"])) if hp_at[k] and hp_at[k].get("ownership") is not None else None
                v, why = default_limit(tags_at[k], class_at[k], sd, state, {}, region, own)
                if class_at[k] not in CITY_CLASSES:
                    numbered = own is None and sd is not None and is_numbered(tags_at[k], sd)
                    guess[k] = "state" if own == "state" or numbered else "local"
            else:
                v, why = estimated_limit(class_at[k]), "estimated"
            limits[k] = v
            src[why] += 1
        cap = rules.park_service_cap(tags_at[k].get("name"), (hp_at[k] or {}).get("ownership"), bool(posted[k]), cfg)
        if cap is not None:
            limits[k] = min(limits[k], cap)

    # A guessed limit follows the curves, as in the build (14.8).
    dm_shape = drive.shape_drive(pxy, cfg["candidate"], cfg["curvature"]["bands"], cfg["drive"])
    pace = dm_shape["avg_speed_ms"] / drive.MPH
    for group in ("state", "local"):
        cap = curve_limit(pace, group)
        if cap is not None:
            for k in range(len(pts)):
                if guess[k] == group:
                    limits[k] = min(limits[k], cap)

    def limit_at(dd):
        i = np.clip(np.searchsorted(d, dd, side="right") - 1, 0, len(limits) - 1)
        return limits[i] * drive.MPH

    dm, dm_shape = drive.analyze_both(pxy, limit_at, cfg["candidate"], cfg["curvature"]["bands"], cfg["drive"], shape=dm_shape)
    ds = drive.scores(dm, dm_shape, cfg["drive"])
    twisty, speed_score = ds["twisty"], ds["speed"]

    # Flow: side roads (other roads crossing or meeting the line) and signs along it.
    fl = cfg["flow"]
    line = shapely.LineString(pxy)
    inner = line.buffer(NODE_M)
    ends = shapely.MultiPoint([pxy[0], pxy[-1]]).buffer(60)
    matched = {match[k] for k in range(len(match)) if match[k] >= 0}
    junction_pts, junction_w = [], 0.0
    own_rank = road_rank(main_class)
    for j, (_, t, wl) in enumerate(ways):
        if j in matched or t.get("highway") in ("service", "track"):
            continue
        hit = wl.intersection(inner)
        # A road running along the line (the same road in pieces) isn't a side road.
        if hit.is_empty or hit.length > 3 * NODE_M:
            continue
        c = hit.centroid
        if ends.contains(c) or any(c.distance(p) < 40 for p in junction_pts):
            continue
        junction_pts.append(c)
        junction_w += junction_weight(road_rank(t.get("highway")), own_rank, fl)
    def at_side_road(pt) -> bool:
        # Where a side road meets the line, or at either end (where the line meets its next road).
        return ends.contains(pt) or any(pt.distance(j) < 25 for j in junction_pts)

    n_stop = sum(1 for kind, t, nx, ny in nodes if kind == "stop" and inner.contains(pt := shapely.Point(nx, ny))
                 and stop_counts(t.get("stop", ""), at_side_road(pt)))
    n_signals = sum(1 for kind, _, nx, ny in nodes if kind == "signals" and inner.contains(shapely.Point(nx, ny)))
    n_rail = sum(1 for kind, _, nx, ny in nodes if kind == "rail" and inner.contains(shapely.Point(nx, ny)))
    n_yield = sum(1 for kind, _, nx, ny in nodes if kind == "yield" and inner.contains(shapely.Point(nx, ny)))
    weight = junction_w + n_stop * fl["stop"] + n_signals * fl["signals"] + n_rail * fl["rail"] + n_yield * fl["yield"]
    flow = g.decay(weight / km, fl["scale"])

    # Elevation.
    ev = cfg["elevation"]
    ed, exy = resample(pxy, pcum, ev["sample_every_m"])
    elon, elat = inv.transform(exy[:, 0], exy[:, 1])
    elev = elevations(np.column_stack([elon, elat]))
    climb = descent = 0.0
    profile_ft: list[int] = []
    elevation = 0.0
    if elev is not None:
        # Bridges: bare-earth elevation dips into the creek below the road (the pipeline drops them too).
        bridges = [ways[j][2] for j in matched if ways[j][1].get("bridge", "no") not in ("no", "")]
        if bridges:
            btree = STRtree(bridges)
            epts = shapely.points(exy[:, 0], exy[:, 1])
            for k, p in enumerate(epts):
                if len(btree.query(p, predicate="dwithin", distance=MATCH_M)):
                    elev[k] = np.nan
    if elev is not None and np.isfinite(elev).sum() >= 2:
        good = np.isfinite(elev)
        elev = np.interp(ed, ed[good], elev[good])
        elev_s, climb, descent = smoothed_climb(elev)
        elevation = elevation_score(climb, descent, km, ev["scale"])
        step = max(1, len(elev_s) // 60)
        profile_ft = [round(float(v) * FT_PER_M) for v in elev_s[::step]]

    # Pavement, surface, quiet.
    # Federal data counts for the whole road only where it covers most of it, as in the build.
    # (Samples are evenly spaced, so a share of samples is a share of the length.)
    enough = MOSTLY * len(pts)
    owners = Counter(h.get("ownership") for h in hp_at if h and h.get("ownership") is not None)
    owner = owners.most_common(1)[0][0] if owners and sum(1 for h in hp_at if h) >= enough else None
    hp_unpaved = sum(1 for h in hp_at if h and h.get("surface_type") in hpms.SURFACE_UNPAVED) >= enough
    aadts = [h["aadt"] for h in hp_at if h and h.get("aadt")]
    iris = [h["iri"] for h in hp_at if h and h.get("iri")]
    aadt = float(np.mean(aadts)) if len(aadts) >= enough else None
    iri = float(np.mean(iris)) if len(iris) >= enough else None
    cracks = [h["cracking_percent"] for h in hp_at if h and h.get("cracking_percent") is not None]
    ruts = [h["rutting"] for h in hp_at if h and h.get("rutting") is not None]
    cracking = float(np.mean(cracks)) if len(cracks) >= enough else None
    rutting = float(np.mean(ruts)) if len(ruts) >= enough else None
    fsys = Counter(int(h["f_system"]) for h in hp_at if h and h.get("f_system"))
    f_system = fsys.most_common(1)[0][0] if fsys else None
    ref = (main_tags.get("ref") or "").split(";")[0].strip()
    state_ref = bool(ref and state_route_ref([code] if code else []).match(ref))
    tagged_paved = main_tags.get("surface") in cfg["surface"]["paved_values"]
    # Roads asked about are out in the country; city streets are left off the map anyway.
    pavement, pavement_why, _ = pavement_score(
        cfg["pavement"], state=state, owner=owner, state_ref=state_ref, hp_unpaved=hp_unpaved,
        iri=iri, cracking=cracking, rutting=rutting, f_system=f_system, highway=main_class, rural=True,
        tagged_paved=tagged_paved, p_unpaved=None, photo_used=False, verdict=None,
    )
    surface, surface_label = surface_score(main_tags, main_class, cfg["surface"])
    if hp_unpaved and not tagged_paved:
        # Federal data says unpaved and the map doesn't say paved (the build's rule).
        surface, surface_label = cfg["surface"]["unpaved"], "likely_unpaved"
    quiet = quiet_score(main_tags, main_class, cfg["quiet"])
    if aadt is not None:
        quiet = quiet_from_traffic(aadt)

    # Scenery (rough): share of the line near woods and near water.
    sc = cfg["scenery"]
    sd_, sxy2 = resample(pxy, pcum, sc["sample_every_m"])
    spts = shapely.points(sxy2[:, 0], sxy2[:, 1])

    def near(kind: str, dist: float) -> float:
        polys = [p for k, p in scenery if k == kind]
        if not polys:
            return 0.0
        st = STRtree(polys)
        return float(np.mean([len(st.query(p, predicate="dwithin", distance=dist)) > 0 for p in spts]))

    forest = near("forest", sc["forest_within_m"])
    water = near("water", sc["water_within_m"])
    wetland = near("wetland", sc["water_within_m"])
    water_eff = min(1.0, max(water, wetland * sc["wetland_weight"]))
    scenic = 100.0 * min(1.0, sc["w_forest"] * forest + sc["w_water"] * water_eff)

    overall = overall_score(dict(twisty=twisty, speed=speed_score, scenic=scenic, flow=flow, elevation=elevation,
                                 quiet=quiet, surface=surface, pavement=pavement), cfg["overall"])
    smin, smax = int(limits.min()), int(limits.max())
    posted_share = float(posted.mean())
    return {
        "scores": {k: round(float(v)) for k, v in dict(
            overall=overall, twisty=twisty, speed=speed_score, pavement=pavement, flow=flow,
            elevation=elevation, scenic=scenic, quiet=quiet, surface=surface).items()},
        "details": {
            "miles": round(km / KM_PER_MILE, 1),
            "state": state,
            "road_class": main_class,
            "speed_limit": f"{smin} mph" if smin == smax else f"{smin} to {smax} mph",
            "speed_limit_posted_share": round(posted_share, 2),
            "pavement_why": pavement_why,
            "surface": surface_label,
            "climb_ft": round(climb * FT_PER_M),
            "descent_ft": round(descent * FT_PER_M),
            "profile_ft": profile_ft,
            "junctions": len(junction_pts),
            "stops": n_stop,
            "signals": n_signals,
            "forest": round(forest, 2),
            "water": round(water, 2),
            "bins": dm.get("bins"),
            "scoring_version": cfg["version"],
            "note": "Scored on request from OpenStreetMap, federal road data, and USGS elevation. Scenery is estimated from map data.",
        },
    }


if __name__ == "__main__":
    print(json.dumps(score_line(sys.argv[1]), indent=2))
