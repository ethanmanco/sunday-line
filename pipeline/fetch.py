"""Download OpenStreetMap extracts and elevation tiles for a region.

Re-runnable: a file is downloaded again only when the server has a newer copy.
Downloads go to data/raw (untrusted data, never executed).
"""
from __future__ import annotations

import datetime as dt
import email.utils
import hashlib
import math
import os
import shutil
import urllib.error
import time
import urllib.request
from pathlib import Path

from .config import Region
from .net import USER_AGENT, use_system_certs
from .rasters import dem_file_name, dem_tile_name, worldcover_file_name, worldcover_tile_name

use_system_certs()

USGS_1AS = (
    "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1/TIFF/current/"
    "{name}/USGS_1_{name}.tif"
)


def _recent_extract(url: str, dest: Path, days: int = 4) -> str | None:
    """Geofabrik points "-latest" at today's dated file before that file is up
    (it answers 404 or 503 for a while each evening). Try the last few days'
    dated files instead: "oregon-latest.osm.pbf" -> "oregon-261121.osm.pbf"."""
    if not url.endswith("-latest.osm.pbf"):
        return None
    today = dt.datetime.now(dt.timezone.utc).date()
    for back in range(1, days + 1):
        day = (today - dt.timedelta(days=back)).strftime("%y%m%d")
        try:
            got = _download_once(url.replace("-latest.osm.pbf", f"-{day}.osm.pbf"), dest)
        except urllib.error.HTTPError:
            continue
        if got != "missing":
            print(f"    latest not posted yet; used the {day} file", flush=True)
            return got
    return None


def _download(url: str, dest: Path, tries: int = 5, wait_if_missing: bool = False) -> str:
    """Download with retries: big state runs hit dropped connections now and then."""
    for attempt in range(tries):
        try:
            try:
                got = _download_once(url, dest)
            except urllib.error.HTTPError as e:
                if not (wait_if_missing and e.code >= 500):
                    raise
                got = "missing"
            if wait_if_missing and got == "missing" and not dest.exists():
                got = _recent_extract(url, dest) or got
            # Geofabrik briefly answers 404 while it publishes each day's files.
            if wait_if_missing and got == "missing" and not dest.exists() and attempt < tries - 1:
                wait = 120 * (attempt + 1)
                print(f"    not found, retry {attempt + 1} in {wait}s", flush=True)
                time.sleep(wait)
                continue
            return got
        except (urllib.error.URLError, ConnectionError, TimeoutError, OSError) as e:
            if isinstance(e, urllib.error.HTTPError) and e.code < 500:
                raise
            if attempt == tries - 1:
                raise
            wait = 15 * (attempt + 1)
            print(f"    retry {attempt + 1} in {wait}s: {e}")
            time.sleep(wait)
    raise RuntimeError("unreachable")


def _md5_matches(url: str, path: Path) -> bool | None:
    """Whether a file is the one the server lists, by the .md5 Geofabrik puts next
    to each extract. None when there's no .md5 to compare with. Catches a file cut
    short and one damaged on the way to disk, which a size can't."""
    if not url.endswith(".osm.pbf"):
        return None
    try:
        req = urllib.request.Request(url + ".md5", headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=60) as resp:
            want = resp.read(200).decode("ascii", "replace").split()
    except OSError as e:  # URLError, HTTPError and timeouts
        print(f"    no checksum to compare with ({e})", flush=True)
        return None
    if not want or len(want[0]) != 32:
        return None
    h = hashlib.md5(usedforsecurity=False)
    with path.open("rb") as f:
        while block := f.read(1 << 20):
            h.update(block)
    return h.hexdigest() == want[0].lower()


def _download_once(url: str, dest: Path, fresh: bool = False) -> str:
    """`fresh` downloads it even when the server has nothing newer."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    if dest.exists() and not fresh:
        req.add_header(
            "If-Modified-Since",
            email.utils.formatdate(dest.stat().st_mtime, usegmt=True),
        )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            tmp = dest.with_suffix(dest.suffix + ".part")
            with tmp.open("wb") as out:
                shutil.copyfileobj(resp, out, length=1 << 20)
            # A dropped connection reads as the end of the file. Kept, it would also get the
            # server's date, so the next run would call half a file "up to date".
            size, got = resp.headers.get("Content-Length"), tmp.stat().st_size
            if size and not resp.headers.get("Content-Encoding") and got != int(size):
                tmp.unlink()
                raise ConnectionError(f"{dest.name}: got {got} of {size} bytes")
            if _md5_matches(url, tmp) is False:
                tmp.unlink()
                raise ConnectionError(f"{dest.name}: doesn't match the server's checksum")
            lm = resp.headers.get("Last-Modified")
            os.replace(tmp, dest)
            if lm:
                ts = email.utils.parsedate_to_datetime(lm).timestamp()
                os.utime(dest, (ts, ts))
            return "downloaded"
    except urllib.error.HTTPError as e:
        if e.code == 304:
            if _md5_matches(url, dest) is False:
                print(f"    {dest.name}: the saved file is damaged; downloading it again", flush=True)
                return _download_once(url, dest, fresh=True)
            return "up to date"
        if e.code == 404:
            return "missing"
        raise


def dem_tile_names(bbox) -> list[str]:
    """USGS tiles are named by their north-west corner, e.g. n33w094."""
    w, s, e, n = bbox
    return [dem_tile_name(top, left)
            for top in range(math.floor(s) + 1, math.ceil(n) + 1)
            for left in range(math.floor(w), math.ceil(e))]


def osm_paths(region: Region) -> list[Path]:
    return [region.raw_dir / "osm" / url.rsplit("/", 1)[1] for url in region.osm_extracts]


def dem_paths(region: Region) -> list[Path]:
    return sorted((region.raw_dir / "dem").glob("*.tif"))


def fetch(region: Region) -> None:
    for url, path in zip(region.osm_extracts, osm_paths(region)):
        status = _download(url, path, wait_if_missing=True)
        print(f"osm  {path.name}: {status} ({path.stat().st_size / 1e6:.0f} MB)")
    if region.dem == "usgs_3dep_1as":
        for name in dem_tile_names(region.bbox):
            path = region.raw_dir / "dem" / dem_file_name(name)
            status = _download(USGS_1AS.format(name=name), path)
            size = f"{path.stat().st_size / 1e6:.0f} MB" if path.exists() else "-"
            print(f"dem  {name}: {status} ({size})")
    else:
        raise SystemExit(f"Unknown DEM source {region.dem!r}")
    if region.landcover == "esa_worldcover_2021":
        for name in worldcover_tile_names(region.bbox):
            path = region.raw_dir / "landcover" / worldcover_file_name(name)
            status = _download(WORLDCOVER.format(name=name), path)
            size = f"{path.stat().st_size / 1e6:.0f} MB" if path.exists() else "-"
            print(f"land {name}: {status} ({size})")
    else:
        raise SystemExit(f"Unknown land cover source {region.landcover!r}")


WORLDCOVER = (
    "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
    "ESA_WorldCover_10m_2021_v200_{name}_Map.tif"
)


def worldcover_tile_names(bbox) -> list[str]:
    """WorldCover tiles are 3 x 3 degrees, named by their south-west corner."""
    w, s, e, n = bbox
    return [worldcover_tile_name(lat, lon)
            for lat in range(math.floor(s / 3) * 3, math.ceil(n / 3) * 3, 3)
            for lon in range(math.floor(w / 3) * 3, math.ceil(e / 3) * 3, 3)]
