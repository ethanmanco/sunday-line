"""Posted limits from a state's speed limit sign survey (plan 13.28). Off until turned on.

    python -m pipeline.signs fetch --state Louisiana

Louisiana DOTD publishes the speed limit signs its contractor surveyed (about
142,000, mostly 2018), parish roads and city streets included, as layer 99 of
its Roads and Highways open data. Its listing says there are "no use
limitations" on the data, provided as is. The build uses a state's survey only
when [speed_signs] in scoring.toml lists it (Louisiana since 2026-12-04, the
owner's decision; other DOTD data stays internal).

A sign counts for a road only when it stands within MATCH_M of the road and its
route name is the road's own name or route number, so a sign on a side street
at a junction isn't taken for the road's limit. Each stretch of road then takes
the nearest matching sign along it, within CARRY_M. A sign lower than the
signs on both sides of it (a school zone or a curve, most likely) reaches only
ZONE_M (plan 14.7: one 25 among ten 45s set a kilometer of South Lakeshore
Drive to 25).

South Carolina, West Virginia and Missouri publish their signs too (plan 172), on
the roads the state keeps. Those don't come with the road's name, so a sign belongs
to whichever road on the map it stands closest to.
"""
from __future__ import annotations

import argparse
import json
import re
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass

import numpy as np
import shapely
from shapely.strtree import STRtree

from .arcgis import layer
from .config import DATA_DIR, load_scoring
from .files import write_text
from .net import USER_AGENT, use_system_certs
from .score_parts import fhwa_limit

SOURCES = {
    "Louisiana": "https://maps.dotd.la.gov/road/rest/services/Roads_and_Highways_OpenData/MapServer/99/query",
}


@dataclass(frozen=True)
class Signs:
    """A state's sign inventory with no road names in it."""
    url: str
    text: str          # the field with the limit: a number, or the words on the sign
    year: int | None   # when they were surveyed; None: the state doesn't say
    where: str = "1=1"


NAMELESS = {
    "South Carolina": Signs("https://smpesri.scdot.org/arcgis/rest/services/Speed_Limit_Signs/MapServer/0", "Legend", 2021),
    # Only the white speed limit signs (R2-1): not work zones, "reduced speed ahead", or curve advisories.
    "West Virginia": Signs("https://gis.transportation.wv.gov/arcgis/rest/services/Roads_And_Highways/Publication_LRS/FeatureServer/111",
                           "SpeedLimit", 2014, "WVDOH_FAB_CODE='R2-1' AND TODATE IS NULL"),
    "Missouri": Signs("https://mapping.modot.mo.gov/arcgis/rest/services/BusinessInt/SDZCrashToolV2/MapServer/1", "LEGEND", None),
}
MATCH_M = 15.0     # a sign this close to the road may be its sign
TOP_MPH = 75       # six West Virginia signs say 80 or 85; no other survey has one over 70 but a 110
CARRY_M = 3000.0   # a sign sets the limit this far along the road, at most
ZONE_M = 300.0     # a lone lower sign (school zone, curve) sets this far at most (plan 14.7)

WORDS = {"ROAD": "RD", "STREET": "ST", "AVENUE": "AVE", "DRIVE": "DR", "LANE": "LN", "HIGHWAY": "HWY",
         "BOULEVARD": "BLVD", "PARKWAY": "PKWY", "COURT": "CT", "CIRCLE": "CIR", "PLACE": "PL",
         "NORTH": "N", "SOUTH": "S", "EAST": "E", "WEST": "W", "LOUISIANA": "LA", "HWY": "HWY"}


def path(state: str):
    return DATA_DIR / "raw" / "signs" / f"{state.lower().replace(' ', '_')}.json"


def norm(name: str | None) -> str:
    """'Turner-Robbins Road' and 'TURNER-ROBBINS RD' both become 'TURNER ROBBINS RD'."""
    if not name:
        return ""
    words = re.sub(r"[^A-Z0-9 ]", " ", name.upper()).split()
    return " ".join(WORDS.get(w, w) for w in words)


def sign_names(route_id: str) -> set[str]:
    """Route IDs look like '031_TURNER-ROBBINS RD_1_1_010' or '999_LA 1_1_1_010'."""
    parts = (route_id or "").split("_")
    return {norm(parts[1])} if len(parts) >= 2 and parts[1] else set()


def sign_limit(text) -> int | None:
    """35 from 35 or 'SPEED LIMIT 35' ('SPEED LIMIT 70 MINIMUM 45' is 70)."""
    m = re.match(r"(?:SPEED LIMIT\s+)?(\d\d)\b", str(text or "").strip().upper())
    v = fhwa_limit(float(m.group(1))) if m else None
    return int(v) if v and v % 5 == 0 else None


def nearest_ways(points, way_ids: list[int], ways) -> list[int | None]:
    """The road each sign stands closest to, within MATCH_M."""
    out: list[int | None] = [None] * len(points)
    i, j = STRtree(ways).query_nearest(points, max_distance=MATCH_M, all_matches=False)
    for a, b in zip(i, j):
        out[a] = way_ids[b]
    return out


def road_names(tags: dict) -> set[str]:
    names = {norm(tags.get(k)) for k in ("name", "alt_name", "old_name")}
    for ref in (tags.get("ref") or "").split(";"):
        names.add(norm(ref))
        m = re.match(r"^\s*LA\s*(\d+)", ref.upper())
        if m:
            names.add(f"HWY {m.group(1)}")  # parishes sign state routes as "HWY 11" too
    return {n for n in names if n}


class SignIndex:
    """The matching signs for roads in one region, projected with `fwd`."""

    def __init__(self, states: list[str], enabled: list[str], fwd, ways=None):
        """`ways`: gives (ids, lines) of the region's roads, for signs that don't name theirs."""
        self.values: list[int] = []
        self.names: list[set[str] | None] = []  # None: the state doesn't say
        pts = []
        for st in states:
            if st not in enabled:
                continue
            if not path(st).exists():
                raise FileNotFoundError(f"{st}'s speed limit signs are turned on but not downloaded: python -m pipeline.signs fetch --state \"{st}\"")
            for s in json.loads(path(st).read_text(encoding="utf-8")):
                if not s.get("v") or s["v"] > TOP_MPH or not isinstance(s.get("x"), float) or not isinstance(s.get("lat"), float):
                    continue
                pts.append((s["x"], s["lat"]))
                self.values.append(int(s["v"]))
                self.names.append(sign_names(s["r"]) if "r" in s else None)
        self.tree = None
        if pts:
            x, y = fwd.transform([p[0] for p in pts], [p[1] for p in pts])
            self.points = shapely.points(np.column_stack([x, y]))
            self.tree = STRtree(self.points)
            self.way: list[int | None] = [None] * len(pts)
            if ways is not None and None in self.names:
                self.way = nearest_ways(self.points, *ways())
            print(f"  speed signs: {len(pts)} ({', '.join(s for s in states if s in enabled)})")

    def __bool__(self) -> bool:
        return self.tree is not None

    def for_road(self, pxy: np.ndarray, pcum: np.ndarray, seg_tags: list[dict], seg_way=()) -> list[int | None]:
        """A sign limit for each segment of a road (pxy: projected points, pcum: distance along)."""
        out: list[int | None] = [None] * (len(pxy) - 1)
        if self.tree is None:
            return out
        line = shapely.LineString(pxy)
        near = self.tree.query(line, predicate="dwithin", distance=MATCH_M)
        if not len(near):
            return out
        mids = (pcum[:-1] + pcum[1:]) / 2
        # Where along the road each matching sign stands, and its value.
        found = []
        seg_at = lambda d: min(len(out) - 1, int(np.searchsorted(pcum, d, side="right")) - 1)  # noqa: E731
        mine = {int(w) for w in seg_way}
        for j in near:
            d = float(line.project(self.points[j]))
            own = self.way[j] in mine if self.names[j] is None else road_names(seg_tags[seg_at(d)]) & self.names[j]
            if own:
                found.append((d, self.values[j]))
        if not found:
            return out
        found.sort()
        ds = np.array([d for d, _ in found])
        vs = [v for _, v in found]
        lone = np.array([lone_lower(vs, k, ds) for k in range(len(vs))])
        for i, m in enumerate(mids):
            gap = abs(ds - m)
            gap[lone & (gap > ZONE_M)] = np.inf  # a lone lower sign only covers its own zone
            k = int(np.argmin(gap))
            if gap[k] <= CARRY_M:
                out[i] = vs[k]
        return out


def lone_lower(vs: list[int], k: int, ds) -> bool:
    """Sign k (signs in order along the road, ds: where each stands) is a short
    lower zone: lower than the nearest different sign on each side, and its run
    of the same value (both directions, or the far end of the zone) spans under
    2 x ZONE_M. A town zone signed at both ends, farther apart, is not lone and
    covers the whole stretch between its signs."""
    v = vs[k]
    i, j = k, k
    while i > 0 and vs[i - 1] == v:
        i -= 1
    while j < len(vs) - 1 and vs[j + 1] == v:
        j += 1
    if i == 0 or j == len(vs) - 1 or vs[i - 1] < v or vs[j + 1] < v:
        return False
    return float(ds[j] - ds[i]) < 2 * ZONE_M


def _ask(url: str, query: dict, tries: int = 5) -> dict:
    """The server's JSON. An error inside a 200 reply is retried too: it has no
    signs in it, so it used to read as the end of the list."""
    q = urllib.parse.urlencode({**query, "f": "json"})
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(f"{url}?{q}", headers={"User-Agent": USER_AGENT}), timeout=300) as r:
                d = json.load(r)
            if d.get("error"):
                raise ValueError(f"the server reported an error: {str(d['error'])[:200]}")
            return d
        except (OSError, ValueError) as e:
            print(f"  retry: {e}")
            if attempt < tries - 1:
                time.sleep(15 * (attempt + 1))
    raise RuntimeError("the sign survey didn't download; the saved one is unchanged")


def _save(state: str, out: list[dict]) -> None:
    dest = path(state)
    dest.parent.mkdir(parents=True, exist_ok=True)
    write_text(dest, json.dumps(out))
    print(f"{state}: {len(out)} signs saved to {dest}")


def fetch_nameless(state: str) -> None:
    s = NAMELESS[state]
    out = []
    for f in layer(s.url, [s.text], s.where):
        v, at = sign_limit(f["attributes"][s.text]), f.get("geometry") or {}
        if v and isinstance(at.get("x"), float) and isinstance(at.get("y"), float):
            out.append({"v": v, "y": s.year, "x": round(at["x"], 6), "lat": round(at["y"], 6)})
    if not out:
        raise RuntimeError(f"{state}: no signs came down; the saved ones are unchanged")
    _save(state, out)


def fetch_missing(states: list[str]) -> None:
    for st in states:
        if st in load_scoring().get("speed_signs", {}).get("states", []) and not path(st).exists():
            fetch(st)


def fetch(state: str) -> None:
    use_system_certs()
    if state in NAMELESS:
        return fetch_nameless(state)
    url = SOURCES[state]
    where = {"where": "ToDate IS NULL"}
    count = _ask(url, {**where, "returnCountOnly": "true"})["count"]
    out, offset = [], 0
    while offset < count:
        d = _ask(url, {**where, "outFields": "RouteID,SpeedLimit,DataYear", "outSR": 4326,
                       "resultOffset": offset, "resultRecordCount": 20000, "orderByFields": "OBJECTID"})
        batch = d.get("features", [])
        out += [{"r": f["attributes"]["RouteID"], "v": f["attributes"]["SpeedLimit"], "y": f["attributes"]["DataYear"],
                 "x": f["geometry"]["x"], "lat": f["geometry"]["y"]} for f in batch if f.get("geometry")]
        offset += len(batch)
        if not batch:
            break
    if offset != count:
        raise RuntimeError(f"{state}: the server has {count} signs but {offset} came down; the saved file is unchanged. Run it again.")
    _save(state, out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["fetch"])
    ap.add_argument("--state", default="Louisiana", choices=sorted({*SOURCES, *NAMELESS}))
    a = ap.parse_args()
    fetch(a.state)
