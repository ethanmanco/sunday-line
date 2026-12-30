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
Speeds from the drive model are a scoring tool only and are never returned, and
neither are its per-section sums (bins), since distance over time is a speed.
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

from . import checked_limits, drive, geometry as g, hpms, polyline, rules
from .build import (
    curve_limit, guess_limit, overall_score, parse_maxspeed, quiet_score, resample, state_route_ref,
    surface_score, typical_numbered_table, utm_epsg,
)
from .busy import share_left
from .config import STATE_CODES, load_region, load_scoring
from .net import SCORER_USER_AGENT, get_with_retry
from .pavement import pavement_score
from .score_parts import (MOSTLY, elevation_score, estimated_limit, fhwa_limit, junction_weight, mostly_state_kept, pick_sections,
                          quiet_from_traffic, road_rank, smoothed_climb, stop_counts)
from .units import FT_PER_M, KM_PER_MILE

USER_AGENT = SCORER_USER_AGENT
OVERPASS = "https://overpass-api.de/api/interpreter"
TERRAIN = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
# USGS 3D Elevation Program, the same bare-earth data the pipeline uses.
USGS_SAMPLES = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples"
ROAD_CLASSES = ("motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
                "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link",
                "living_street", "service", "road", "track")
NEAR_PLACE_M = 15000  # the road is "near" a town this close, or the closest village
MATCH_M = 25        # a line point belongs to the nearest OSM road this close
NODE_M = 15         # stop signs, signals, and crossings this close count
MAX_KM = 120        # longer lines are too much for one request
HPMS_PAGE = 2000    # federal sections per request (the server's own limit)
ENOUGH_HEIGHTS = 0.9  # part of a batch that needs a height before USGS counts as answering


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
    """Overpass's answer. It can time out or run out of memory half way and still
    reply 200, with the roads it had so far and a `remark`; a road scored from
    that would miss side roads, signs or its state, so it waits for a retry."""
    try:
        d = json.loads(_get(OVERPASS, urllib.parse.urlencode({"data": query}).encode()))
    except (RuntimeError, ValueError) as e:
        raise ServiceDown("OpenStreetMap's server didn't answer") from e
    if d.get("remark") or "elements" not in d:
        raise ServiceDown(f"OpenStreetMap's server gave a partial answer: {str(d.get('remark'))[:200]}")
    return d


# ---------- elevation ----------------------------------------------------------

def _tile(lon: float, lat: float, z: int) -> tuple[float, float]:
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def usgs_elevations(lonlat: np.ndarray) -> np.ndarray | None:
    """Bare-earth meters above sea level at each point (USGS 3DEP), in batches.
    None unless every batch answers: a missing batch would be drawn as a straight
    line between its neighbors, which flattens the hills out of the road."""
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
        if d.get("error"):  # ArcGIS reports errors inside a 200 reply
            return None
        for smp in d.get("samples", []):
            try:
                out[start + int(smp["locationId"])] = float(smp["value"])
            except (KeyError, ValueError, TypeError, IndexError):
                continue
        if np.isfinite(out[start:start + len(chunk)]).mean() < ENOUGH_HEIGHTS:
            return None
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
    """Federal road sections in the box, page by page. ServiceDown when the server
    fails or reports an error (ArcGIS does that inside a 200 reply): without this
    data a posted 55 became a guessed 45."""
    w, s, e, n = bbox
    out: list[dict] = []
    offset = 0
    while True:
        try:
            q = dict(
                where="1=1", geometry=f"{w},{s},{e},{n}", geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326,
                spatialRel="esriSpatialRelIntersects", outFields=",".join(hpms.fields_for(state_code)), returnGeometry="true",
                geometryPrecision=6, orderByFields="objectid", resultOffset=offset, resultRecordCount=HPMS_PAGE, f="geojson",
            )
            d = json.loads(_get(hpms.SERVICE.format(st=state_code, year=hpms.YEAR) + "?" + urllib.parse.urlencode(q)))
        except (RuntimeError, ValueError) as e:
            raise ServiceDown("federal road data didn't answer") from e
        if d.get("error") or "features" not in d:
            raise ServiceDown(f"federal road data reported an error: {str(d.get('error'))[:200]}")
        page = d["features"]
        out += [f for f in page if f.get("geometry")]
        offset += len(page)
        if len(page) < HPMS_PAGE:
            return out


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
  way["landuse"~"^(residential|commercial|retail)$"]({bb});
);
out geom tags;
is_in({mid_lat},{mid_lon})->.a;
(
  area.a["boundary"="administrative"]["admin_level"="4"];
  area.a["boundary"~"^(protected_area|national_park)$"];
);
out tags;
node["place"~"^(city|town|village|hamlet)$"]["name"](around:{NEAR_PLACE_M},{mid_lat},{mid_lon});
out;"""
    osm = overpass(q)["elements"]

    def proj(coords):
        xs, ys = fwd.transform([c["lon"] for c in coords], [c["lat"] for c in coords])
        return np.column_stack([xs, ys])

    ways, nodes, scenery, state = [], [], [], None
    built_up = []    # mapped neighborhoods and shops: a residential street there is a city street
    places = []      # (not a town, how far from the middle, name), so the smallest is the one to name
    mid_xy = np.array([c[0] for c in fwd.transform([mid_lon], [mid_lat])])
    in_park = False  # the middle of the road is inside a park or other protected land
    for el in osm:
        t = el.get("tags", {})
        if el["type"] == "area":
            if t.get("boundary") == "administrative":
                state = t.get("name", state)
            else:
                in_park = True
            continue
        if el["type"] == "node" and "place" in t:
            xs, ys = fwd.transform([el["lon"]], [el["lat"]])
            places.append((t["place"] not in ("city", "town"), float(np.hypot(*(np.array([xs[0], ys[0]]) - mid_xy))), t["name"]))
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
        elif el["type"] == "way" and t.get("landuse") in ("residential", "commercial", "retail"):
            if len(el.get("geometry", [])) >= 4:
                built_up.append(shapely.make_valid(shapely.Polygon(proj(el["geometry"]))))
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
    hp_at = pick_sections([h[1] for h in hp_lines], [h[0] for h in hp_lines], pts, MATCH_M)
    kept_by_state = mostly_state_kept(hp_at, np.ones(len(pts)))  # evenly spaced points
    route_ref = state_route_ref([code] if code else [])
    typical = typical_numbered_table()
    in_town = np.zeros(len(pts), dtype=bool)
    if built_up:
        in_town[np.unique(STRtree(built_up).query(pts, predicate="intersects")[0])] = True

    # Speed limits along the line: OSM posted, then FHWA posted, then the state's rules.
    pts_ll = np.column_stack(inv.transform(sxy[:, 0], sxy[:, 1]))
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
        elif fhwa_limit(hpl, tags_at[k].get("highway")) is not None:
            limits[k], posted[k] = fhwa_limit(hpl), True
            src["posted"] += 1
        else:
            if region is not None:
                v, why, guess[k] = guess_limit(
                    tags_at[k], class_at[k], ownership=(hp_at[k] or {}).get("ownership"), route_ref=route_ref,
                    kept_by_state=kept_by_state, in_town=bool(in_town[k]), in_park=in_park, sd=sd, state=state,
                    typical=typical, region=region)
            else:
                v, why = estimated_limit(class_at[k]), "estimated"
            limits[k] = v
            src[why] += 1
        if imperial and posted[k]:
            limits[k] = checked_limits.raised(limits[k], tags_at[k].get("name"), *pts_ll[k])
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
    state_ref = bool(ref and route_ref.match(ref))
    tagged_paved = main_tags.get("surface") in cfg["surface"]["paved_values"]
    # Roads asked about are out in the country; city streets are left off the map anyway.
    pavement, pavement_why, pavement_known = pavement_score(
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
                                 quiet=quiet, surface=surface, pavement=pavement,
                                 pavement_known=int(pavement_known)), cfg["overall"])
    overall *= share_left(aadt=aadt, signals=n_signals, stops=n_stop, miles=km / KM_PER_MILE)  # plan 178
    smin, smax = int(limits.min()), int(limits.max())
    posted_share = float(posted.mean())
    # Points are evenly spaced, so a share of them is a share of the length.
    not_drivers = rules.not_drivers(
        share={v: float((limits >= v).mean()) for v in rules.SHARE_MPH}, overall=round(overall),
        paved=surface_label not in ("unpaved", "likely_unpaved"), pavement=pavement, pavement_measured=pavement_known,
        miles=km / KM_PER_MILE, cfg=cfg,
        probably_gravel=rules.back_road(
            highway=main_class, maintained_by="state" if owner == 1 or state_ref else None,
            untagged_share=float(np.mean([not t.get("surface") for t in tags_at])), pavement_measured=pavement_known,
            homes_per_km=None, name=main_tags.get("name"), ref=main_tags.get("ref"), cfg=cfg))
    return {
        "scores": {k: round(float(v)) for k, v in dict(
            overall=overall, twisty=twisty, speed=speed_score, pavement=pavement, flow=flow,
            elevation=elevation, scenic=scenic, quiet=quiet, surface=surface,
            # 0: nobody measured it, so Pavement is only a guess and Overall left it out (plan 14.2).
            pavement_known=int(pavement_known)).items()},
        "details": {
            "miles": round(km / KM_PER_MILE, 1),
            "state": state,
            "road_class": main_class,
            # The rest of what a scored road shows (plan 134).
            "near": min(places)[2] if places else None,
            "traffic": round(aadt) if aadt is not None else None,
            "way": Counter(ways[m][0] for m in match if m >= 0).most_common(1)[0][0],
            "speed_limit": f"{smin} mph" if smin == smax else f"{smin} to {smax} mph",
            "speed_limit_posted_share": round(posted_share, 2),
            "pavement_why": pavement_why,
            "surface": surface_label,
            # Why it isn't a driver's road; empty: it is one, once it's approved for the public map (plan 130).
            "not_drivers": not_drivers,
            "climb_ft": round(climb * FT_PER_M),
            "descent_ft": round(descent * FT_PER_M),
            "profile_ft": profile_ft,
            "junctions": len(junction_pts),
            "stops": n_stop,
            "signals": n_signals,
            "forest": round(forest, 2),
            "water": round(water, 2),
            "scoring_version": cfg["version"],
            "note": "Scored on request from OpenStreetMap, federal road data, and USGS elevation. Scenery is estimated from map data.",
        },
    }


if __name__ == "__main__":
    print(json.dumps(score_line(sys.argv[1]), indent=2))
