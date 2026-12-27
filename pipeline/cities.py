"""The best driver's roads near each city, for its page (plan 168).

    python -m pipeline cities

Reads the places in pipeline/tables/cities.json (chosen once, by
scripts/pick_cities.py) and the published map squares, and writes
public/data/us/cities.json:

  cities  each place: its spot, how far out its list goes, how many driver's
          roads are that close, and its picks as [road ID, miles, direction]
  roads   the picked roads, once each, light

`tiles` and `nicknames` run it too: it reads what they wrote.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np

from . import polyline
from .config import STATE_CODES
from .files import write_text

REPO = Path(__file__).resolve().parents[1]
CITIES = Path(__file__).parent / "tables" / "cities.json"
PLACES = REPO / "public" / "data" / "places.json"
DEST = REPO / "public" / "data" / "us"

KEEP = 20
# How far out a list goes, and the Overall all its roads need for it to stop
# there: a town with 20 great roads next door doesn't need the ones 50 miles off.
RADII = ((35, 80), (50, 70), (75, 0))
# When picking, a mile of driving costs this much Overall, so a road next door
# beats one a point better at the far edge.
PER_MILE = 0.2
KNOWN = 5
TOWNS = 6
# The Census names a few cities after the county they merged with.
CENSUS_NAMES = {
    "Nashville-Davidson": "Nashville", "Louisville/Jefferson County": "Louisville", "Lexington-Fayette": "Lexington",
    "Augusta-Richmond County": "Augusta", "Macon-Bibb County": "Macon", "Athens-Clarke County": "Athens", "Boise City": "Boise",
    "Urban Honolulu": "Honolulu", "Butte-Silver Bow": "Butte", "Anaconda-Deer Lodge County": "Anaconda",
    "Helena-West Helena": "Helena",
}
WINDS = ("north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest")
MI = 69.05  # miles in a degree of latitude


def base_name(r: dict) -> tuple[str, str | None]:
    """The road a stretch belongs to: "US 16 (US 16)" and "US 16" are one."""
    return re.sub(r"\s*\(.*?\)", "", r["name"]).strip().lower(), r.get("state")


class CityRoads:
    """Every driver's road, ready to ask which are near a place."""

    def __init__(self, roads: list[dict]):
        self.roads = sorted(roads, key=lambda r: ((r["bbox"][1] + r["bbox"][3]) / 2, r["id"]))
        mid = [[(r["bbox"][0] + r["bbox"][2]) / 2, (r["bbox"][1] + r["bbox"][3]) / 2] for r in self.roads]
        self.points = np.array([[r["start"], r["end"], m] for r, m in zip(self.roads, mid)], float).reshape(-1, 3, 2)
        self.mid_lat = self.points[:, 2, 1]
        self.overall = np.array([r["scores"]["overall"] for r in self.roads], float)
        self.twisty = np.array([r["scores"]["twisty"] for r in self.roads], float)
        self.names = [base_name(r) for r in self.roads]
        self.at = {r["id"]: j for j, r in enumerate(self.roads)}

    def _near(self, lng: float, lat: float, radius: float) -> tuple[np.ndarray, np.ndarray]:
        """The roads within `radius` miles (either end or the middle), and how far each is."""
        room = (radius + 30) / MI
        a, b = np.searchsorted(self.mid_lat, [lat - room, lat + room])
        p = self.points[a:b]
        d = np.hypot((p[:, :, 0] - lng) * np.cos(np.radians(lat)), p[:, :, 1] - lat).min(axis=1) * MI
        i = np.flatnonzero(d <= radius)
        return a + i, d[i]

    def count_within(self, lng: float, lat: float, radius: float, overall: float) -> int:
        return int((self.overall[self._near(lng, lat, radius)[0]] >= overall).sum())

    def picks(self, lng: float, lat: float) -> tuple[int, list[int], int]:
        """How far out the list goes, its roads best first, and how many driver's roads are that close."""
        ids, radius, total = [], 0, 0
        for radius, enough in RADII:
            i, d = self._near(lng, lat, radius)
            total = len(i)
            worth = self.overall[i] - PER_MILE * d
            ids, seen = [], set()
            for j in i[np.lexsort((i, -self.twisty[i], -worth))]:
                if self.names[j] in seen:
                    continue
                seen.add(self.names[j])
                ids.append(int(j))
                if len(ids) == KEEP:
                    break
            if len(ids) == KEEP and self.overall[ids].min() >= enough:
                break
        ids.sort(key=lambda j: (-self.overall[j], -self.twisty[j], self.roads[j]["id"]))
        return radius, ids, total

    def way_to(self, lng: float, lat: float, j: int) -> tuple[int, str]:
        """Miles to the nearest part of a road, and which way it lies."""
        dx = (self.points[j, :, 0] - lng) * np.cos(np.radians(lat))
        dy = self.points[j, :, 1] - lat
        d = np.hypot(dx, dy)
        k = int(d.argmin())
        return round(float(d[k]) * MI), WINDS[round(float(np.degrees(np.arctan2(dx[k], dy[k]))) / 45) % 8]


def load_places() -> list[list]:
    return json.loads(PLACES.read_text(encoding="utf-8"))["places"]


def published_drivers(dest: Path = DEST) -> list[dict]:
    files = [p for p in sorted((dest / "map").glob("*.json")) if not p.stem.endswith("-other")]
    if not files:
        raise SystemExit("No road squares in public/data/us/map. Run tiles first.")
    return [r for f in files for r in json.loads(f.read_text(encoding="utf-8"))["roads"] if r["category"] == "drivers"]


def towns_near(places: list[list], city: dict, radius: float, keep: int = TOWNS) -> list[list]:
    """The biggest places around a city that are clear of it and each other, to find your way on the small map."""
    k = np.cos(np.radians(city["lat"]))

    def apart(a, b) -> float:
        return float(np.hypot((a[0] - b[0]) * k, a[1] - b[1])) * MI

    kept = [(city["lng"], city["lat"])]
    out = []
    for name, _, lng, lat, _ in places:  # biggest first
        if abs(lat - city["lat"]) * MI > radius or apart((lng, lat), kept[0]) > radius * .92:
            continue
        if min(apart((lng, lat), p) for p in kept) < radius * .36:
            continue
        kept.append((lng, lat))
        out.append([CENSUS_NAMES.get(name, name), lng, lat])
        if len(out) == keep:
            break
    return out


def known_near(index: CityRoads, named: list[dict], city: dict, radius: float, listed: list[int]) -> list[list]:
    """Roads near a city that go by a name people know, and aren't in its list:
    the best stretch of each as [road ID, miles, direction, name], best first."""
    skip = {index.names[j] for j in listed}
    near = set(index._near(city["lng"], city["lat"], radius)[0].tolist())
    out, used = [], set()
    for n in named:
        ids = [index.at[r[0]] for r in n["roads"] if r[0] in index.at]
        # One stretch in the list is enough for the whole road.
        if any(j in listed for j in ids):
            continue
        ids = [j for j in ids if j in near and index.names[j] not in skip and j not in used]
        if ids:
            j = max(ids, key=lambda j: (index.overall[j], index.twisty[j], index.roads[j]["id"]))
            used.add(j)
            out.append([index.roads[j]["id"], *index.way_to(city["lng"], city["lat"], j), n["names"][0]])
    out.sort(key=lambda x: (-index.overall[index.at[x[0]]], x[0]))
    return out[:KNOWN]


def _row(r: dict) -> dict:
    """What a list row and the small map need of a road."""
    coords = polyline.decode(r["line"])
    keep = 9
    if len(coords) > keep:
        coords = [coords[round(i * (len(coords) - 1) / (keep - 1))] for i in range(keep)]
    row = {k: r[k] for k in ("id", "name", "ref", "near", "state", "length_m", "speed")}
    row["scores"] = {k: r["scores"][k] for k in ("overall", "twisty", "pavement", "pavement_known") if k in r["scores"]}
    row["line"] = polyline.encode(coords)
    return row


def city_lists(roads: list[dict], cities: list[dict], places: list[list], named: list[dict]) -> dict:
    index = CityRoads(roads)
    states = {code: name for name, code in STATE_CODES.items()}
    used: dict[str, dict] = {}
    out = []
    for c in cities:
        radius, ids, total = index.picks(c["lng"], c["lat"])
        known = known_near(index, named, c, radius, ids)
        for rid in [index.roads[j]["id"] for j in ids] + [k[0] for k in known]:
            used[rid] = _row(index.roads[index.at[rid]])
        out.append({**c, "state": states[c["st"]], "miles": radius, "drivers": total,
                    "roads": [[index.roads[j]["id"], *index.way_to(c["lng"], c["lat"], j)] for j in ids],
                    "known": known, "towns": towns_near(places, c, radius)})
    return {"cities": out, "roads": dict(sorted(used.items()))}


def write(dest: Path = DEST) -> int:
    cities = json.loads(CITIES.read_text(encoding="utf-8"))["cities"]
    nick = dest / "nicknames.json"
    named = json.loads(nick.read_text(encoding="utf-8"))["nicknames"] if nick.exists() else []
    generated = json.loads((dest / "index.json").read_text(encoding="utf-8"))["generated"]
    data = {"generated": generated, **city_lists(published_drivers(dest), cities, load_places(), named)}
    write_text(dest / "cities.json", json.dumps(data, separators=(",", ":"), ensure_ascii=False))
    return len(cities)
