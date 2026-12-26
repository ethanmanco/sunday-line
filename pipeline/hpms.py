"""Road facts from the federal Highway Performance Monitoring System (HPMS).

    python -m pipeline hpms --region shreveport
    python -m pipeline hpms --region ar

Each state DOT reports its roads to the Federal Highway Administration every
year: who maintains each road, its functional class, surface type, posted
speed limit, traffic, lane width, shoulders, and (on sampled roads) measured
roughness (IRI). FHWA publishes it as public domain data at geo.dot.gov.

This downloads the sections inside the region's box, for each of the region's
states, and caches them under data/raw/hpms/. `score` then matches them to candidate roads.
"""
from __future__ import annotations

import argparse
import functools
import json
import time
from concurrent.futures import ThreadPoolExecutor
import urllib.error
import urllib.parse
import urllib.request

from .config import Region, load_region
from .net import USER_AGENT, use_system_certs

use_system_certs()

YEAR = 2024
SERVICE = "https://geo.dot.gov/server/rest/services/Hosted/HPMS_FULL_{st}_{year}/FeatureServer/0/query"
FIELDS = [
    "f_system", "ownership", "surface_type", "iri", "speed_limit", "aadt",
    "through_lanes", "lane_width", "shoulder_type", "routesigning", "routenumber",
]
# Pavement condition (13.26): cracking (% of the lane) and rutting (inches). Asked
# for only where the service lists them, so a name it spells differently can't
# break the whole request.
PAVEMENT_FIELDS = ["cracking_percent", "rutting"]
PAGE = 2000
# Pages fetched at once. The server is public and returns errors when busy
# (Virginia and Pennsylvania failed at 6), so keep this low.
WORKERS = 3

# HPMS Field Manual code tables (only the values we use).
OWNER_STATE = {1}                 # State Highway Agency
OWNER_COUNTY = {2}                # County Highway Agency
OWNER_CITY = {3, 4}               # Town or township, city or municipal
SURFACE_UNPAVED = {1}             # 1 = unpaved


def _get(url: str, tries: int = 9) -> dict:
    """JSON from a data server, tried again when it fails. ArcGIS and Socrata can
    report an error inside a 200 reply; read as data, that's an empty page."""
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=180) as resp:
                d = json.load(resp)
            if isinstance(d, dict) and d.get("error"):
                raise ValueError(f"the server reported an error: {str(d.get('error'))[:200]}")
            return d
        except (urllib.error.URLError, TimeoutError, ConnectionError, ValueError) as e:
            if attempt == tries - 1:
                break
            wait = min(120, 10 * 2 ** attempt)  # 10 s, 20 s, 40 s, ... up to 2 minutes
            print(f"    retry {attempt + 1} in {wait}s: {e}")
            time.sleep(wait)
    raise RuntimeError(f"HPMS request failed: {url[:120]}")


@functools.lru_cache(maxsize=64)
def fields_for(st: str) -> tuple[str, ...]:
    """The fields to ask geo.dot.gov for: ours, plus the pavement ones its layer has.
    Fails when the layer can't be read: guessing "none" left a whole state without
    cracking and rutting, and nothing said so."""
    layer = SERVICE.format(st=st, year=YEAR).removesuffix("/query")
    have = {f["name"].lower() for f in _get(layer + "?f=json", tries=4).get("fields") or []}
    if not have:
        raise RuntimeError(f"HPMS {st}: the server listed no fields")
    return tuple(FIELDS + [f for f in PAVEMENT_FIELDS if f in have])


def _fhwa_count(url: str) -> int | None:
    """Sections in the box from geo.dot.gov, or None if the server isn't answering (asked twice, no long retries)."""
    for attempt in range(2):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=90) as resp:
                count = json.load(resp).get("count")
            if isinstance(count, int):
                return count
        except (urllib.error.URLError, TimeoutError, ConnectionError, ValueError) as e:
            print(f"    FHWA count failed: {e}")
        if attempt == 0:
            time.sleep(15)
    return None


# The same 2024 "Spatial Full Join" sections, published by DOT on its open data
# site (Socrata). Checked 2026-11-29: around Shreveport it held exactly the
# 125,634 Louisiana sections geo.dot.gov gave, with identical field totals.
OPEN_DATA = "https://data.transportation.gov/resource/42um-tgh5.geojson"
OPEN_PAGE = 20000
# The 2025 edition, on the same site with the same columns (plan 166). States measure
# different roads each year, so only its measurements are used, on top of 2024's.
NEWER_YEAR = 2025
NEWER_DATA = "https://data.transportation.gov/resource/6uzi-vq42.geojson"
MEASURED_FIELDS = ["iri"] + PAVEMENT_FIELDS
NEWER_PAGE = 50000  # small records, and the server takes about 45 seconds a page whatever its size
# Its names for our fields, where they differ.
OPEN_NAMES = {"routesigning": "route_signing", "routenumber": "route_number"}
FIPS = {
    "AL": 1, "AK": 2, "AZ": 4, "AR": 5, "CA": 6, "CO": 8, "CT": 9, "DE": 10, "DC": 11, "FL": 12, "GA": 13,
    "HI": 15, "ID": 16, "IL": 17, "IN": 18, "IA": 19, "KS": 20, "KY": 21, "LA": 22, "ME": 23, "MD": 24,
    "MA": 25, "MI": 26, "MN": 27, "MS": 28, "MO": 29, "MT": 30, "NE": 31, "NV": 32, "NH": 33, "NJ": 34,
    "NM": 35, "NY": 36, "NC": 37, "ND": 38, "OH": 39, "OK": 40, "OR": 41, "PA": 42, "RI": 44, "SC": 45,
    "SD": 46, "TN": 47, "TX": 48, "UT": 49, "VT": 50, "VA": 51, "WA": 53, "WV": 54, "WI": 55, "WY": 56,
    "PR": 72,
}


def _number(v):
    """The open data site sends numbers as text; geo.dot.gov sent numbers. Match geo.dot.gov."""
    if v is None:
        return None
    x = float(v)
    return int(x) if x.is_integer() else x


def check_count(st: str, got: int, want: int) -> None:
    """Stops before a short download is saved: the saved file is reused as is, so
    a lost page would quietly stay lost."""
    if got != want:
        raise RuntimeError(f"HPMS {st}: the server has {want} sections here but {got} came down. Nothing saved; run it again.")


def _download_open_data(st: str, bbox, dest, url: str = OPEN_DATA, fields: list[str] = FIELDS + PAVEMENT_FIELDS,
                        only: str = "", size: int = OPEN_PAGE) -> None:
    w, s, e, n = bbox
    box = f"POLYGON(({w} {s}, {e} {s}, {e} {n}, {w} {n}, {w} {s}))"
    where = f"stateid={FIPS[st]} AND intersects(line, '{box}')" + (f" AND ({only})" if only else "")
    select = ",".join([OPEN_NAMES.get(f, f) for f in fields] + ["line"])
    counted = _get(url.replace(".geojson", ".json") + "?" + urllib.parse.urlencode({"$select": "count(*) as n", "$where": where}))
    feats: list = []
    offset = 0
    while True:
        q = {"$select": select, "$where": where, "$order": ":id", "$limit": size, "$offset": offset}
        page = _get(url + "?" + urllib.parse.urlencode(q)).get("features", [])
        for f in page:
            g = f.get("geometry")
            if not g:
                continue
            p = f.get("properties") or {}
            props = {k: _number(p.get(OPEN_NAMES.get(k, k))) for k in fields}
            # Six decimals, as geo.dot.gov gave (about 10 cm).
            if g["type"] == "LineString":
                g = {"type": "LineString", "coordinates": [[round(x, 6), round(y, 6)] for x, y, *_ in g["coordinates"]]}
            elif g["type"] == "MultiLineString":
                g = {"type": "MultiLineString", "coordinates": [[[round(x, 6), round(y, 6)] for x, y, *_ in ln] for ln in g["coordinates"]]}
            feats.append({"type": "Feature", "geometry": g, "properties": props})
        offset += len(page)
        if len(page) < size:
            break
        if offset % 100000 < size:
            print(f"  {st}: {len(feats)} sections")
    check_count(st, offset, int(counted[0]["n"]))
    part = dest.with_suffix(".part")
    part.write_text(json.dumps({"type": "FeatureCollection", "features": feats}), encoding="utf-8")
    part.replace(dest)
    print(f"  {st}: {len(feats)} sections saved (data.transportation.gov)")


def cache_path(region: Region, st: str):
    return region.raw_dir / "hpms" / f"{st}_{YEAR}_{region.slug}.geojson"


def newer_path(region: Region, st: str):
    return region.raw_dir / "hpms" / f"{st}_{NEWER_YEAR}_measured_{region.slug}.geojson"


def download_newer(region: Region) -> None:
    """The sections the newer edition measured, for the region's states."""
    for st in region.state_codes:
        dest = newer_path(region, st)
        if dest.exists():
            print(f"  {st} {NEWER_YEAR}: cached")
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        _download_open_data(st, region.bbox, dest, url=NEWER_DATA, fields=MEASURED_FIELDS,
                            only="iri > 0 OR cracking_percent IS NOT NULL OR rutting IS NOT NULL", size=NEWER_PAGE)


def newest(newer: dict | None, older: dict | None, field: str) -> float | None:
    """A measurement from the newer edition, else the older one. A roughness of 0 is no measurement."""
    for rec in (newer, older):
        v = rec.get(field) if rec else None
        if v is not None and not (field == "iri" and v <= 0):
            return v
    return None


def download(region: Region, states: list[str] | None = None) -> None:
    """Federal road sections for `states` (postal codes; default: the region's states)."""
    if states is None:
        states = region.state_codes
    if not states:
        print("  hpms: region lists no US states; skipped")
        return
    w, s, e, n = region.bbox
    for st in states:
        dest = cache_path(region, st)
        if dest.exists():
            print(f"  {st}: cached")
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        base = dict(
            where="1=1", geometry=f"{w},{s},{e},{n}", geometryType="esriGeometryEnvelope",
            inSR=4326, spatialRel="esriSpatialRelIntersects",
        )
        url = SERVICE.format(st=st, year=YEAR)
        count = _fhwa_count(url + "?" + urllib.parse.urlencode({**base, "returnCountOnly": "true", "f": "json"}))
        if count is None:
            # geo.dot.gov down (it was for days in Nov 2026): the same 2024 data from DOT's open data site.
            print(f"  {st}: FHWA's server isn't answering; using data.transportation.gov")
            _download_open_data(st, region.bbox, dest)
            continue

        def page(offset: int) -> tuple[int, list]:
            q = dict(
                base, outSR=4326, outFields=",".join(fields_for(st)), returnGeometry="true", geometryPrecision=6,
                orderByFields="objectid", resultOffset=offset, resultRecordCount=PAGE, f="geojson",
            )
            d = _get(url + "?" + urllib.parse.urlencode(q))
            got = d.get("features", [])
            return len(got), [f for f in got if f.get("geometry")]

        offsets = list(range(0, count, PAGE))
        print(f"  {st}: {count} sections in {len(offsets)} pages")
        feats: list = []
        came = 0  # counted before the ones with no line are dropped, to compare with the server's count
        with ThreadPoolExecutor(WORKERS) as pool:
            for i, (n_page, batch) in enumerate(pool.map(page, offsets), 1):
                came += n_page
                feats += batch
                if i % 20 == 0:
                    print(f"  {st}: {len(feats)} sections")
        check_count(st, came, count)
        part = dest.with_suffix(".part")
        part.write_text(json.dumps({"type": "FeatureCollection", "features": feats}), encoding="utf-8")
        part.replace(dest)
        print(f"  {st}: {len(feats)} sections saved")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--region", default="shreveport")
    args = ap.parse_args()
    region = load_region(args.region)
    download(region)
    download_newer(region)


if __name__ == "__main__":
    main()
