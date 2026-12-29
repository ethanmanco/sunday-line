"""License plate cameras for the map's camera layer (plan 53).

Reads an OpenStreetMap file (the US extract, or one already cut down to the
cameras) and writes cameras.json: every node tagged surveillance:type=ALPR, as
[lon, lat, direction...]. These are the cameras DeFlock volunteers map in
OpenStreetMap; only the place and the way each one faces are kept.

    python -m pipeline.cameras us-alpr.osm.pbf cameras.json
    python -m pipeline.cameras squares cameras.json cams     (one small file per 1 degree square)

The squares are for road pages, which count the cameras along one road (plan 73)
without loading the whole country. cams/index.json says how many are in each.

The first command also writes camera-info.json beside its output: who makes and
runs each camera (plan 131). The second one finds it there and writes
cams/info/<square>.json, loaded only when someone taps a camera.
"""

from __future__ import annotations

import datetime as dt
import json
import math
import re
import shutil
import sys
from pathlib import Path

import osmium

CARDINAL = {
    "N": 0, "NNE": 22.5, "NE": 45, "ENE": 67.5, "E": 90, "ESE": 112.5, "SE": 135, "SSE": 157.5,
    "S": 180, "SSW": 202.5, "SW": 225, "WSW": 247.5, "W": 270, "WNW": 292.5, "NW": 315, "NNW": 337.5,
}
INFO = "camera-info.json"
NUM = r"\d{1,3}(?:\.\d+)?"


def _one(part: str) -> float | None:
    """One direction: degrees, a compass point, or a range (its middle, the short way round)."""
    p = part.strip().upper()
    if p in CARDINAL:
        return CARDINAL[p]
    if re.fullmatch(NUM, p):
        return float(p) % 360
    m = re.fullmatch(rf"({NUM})\s*-\s*({NUM})", p)
    if m:
        a, b = float(m.group(1)) % 360, float(m.group(2)) % 360
        span = (b - a) % 360
        return (a + span / 2) % 360
    return None


def directions(value: str | None) -> list[int]:
    """Every way a camera faces, whole degrees, no repeats, in the order given."""
    out: list[int] = []
    for part in (value or "").split(";"):
        d = _one(part)
        if d is None:
            continue
        deg = round(d) % 360
        if deg not in out:
            out.append(deg)
    return out


class _Reader(osmium.SimpleHandler):
    def __init__(self) -> None:
        super().__init__()
        self.points: list[list[float | int]] = []
        self.info: list[list] = []

    def node(self, n) -> None:
        if n.tags.get("surveillance:type") != "ALPR" or not n.location.valid():
            return
        dirs = directions(n.tags.get("direction") or n.tags.get("camera:direction"))
        lon, lat = round(n.location.lon, 5), round(n.location.lat, 5)
        self.points.append([lon, lat, *dirs])
        self.info.append([lon, lat, n.id, *details(dict(n.tags)),
                          n.timestamp.strftime("%Y-%m") if n.timestamp else "", zone(dict(n.tags))])


def _text(tags: dict[str, str], *keys: str) -> str:
    """The first of these tags with something in it, on one line and not too long to show."""
    for k in keys:
        v = " ".join(tags.get(k, "").split())
        if v and v.lower() not in ("unknown", "yes", "no", "none"):
            return v[:60]
    return ""


def details(tags: dict[str, str]) -> list[str]:
    """Who makes a camera, who runs it, and what it's mounted on; "" where nobody mapped it."""
    return [_text(tags, "manufacturer", "brand"), _text(tags, "operator"),
            _text(tags, "camera:mount").split(":")[0].replace("_", " ")]


def zone(tags: dict[str, str]) -> str:
    """What kind of place it watches: "traffic", "parking"."""
    return _text(tags, "surveillance:zone").replace("_", " ").replace(";", ", ")


def read(path: Path) -> tuple[list[list[float | int]], list[list]]:
    """The cameras for the map, and the details behind each one (plan 131)."""
    r = _Reader()
    r.apply_file(str(path))
    # A stable order, so an unchanged week makes an unchanged file.
    return sorted(r.points, key=lambda p: (p[1], p[0])), sorted(r.info, key=lambda p: (p[1], p[0], p[2]))


def by_square(points: list[list]) -> dict[str, list]:
    squares: dict[str, list] = {}
    for p in points:
        squares.setdefault(f"{math.floor(p[1])}_{math.floor(p[0])}", []).append(p)
    return squares


def write_squares(points: list[list[float | int]], dest: Path, info: list[list] | None = None) -> dict[str, int]:
    """One file per square, named like the road squares (south-west corner: 32_-94), and the index."""
    squares = by_square(points)
    if dest.exists():
        shutil.rmtree(dest)  # a square whose last camera is gone leaves no file behind
    dest.mkdir(parents=True)
    for key, ps in squares.items():
        (dest / f"{key}.json").write_text(json.dumps({"cameras": ps}, separators=(",", ":")), encoding="utf-8")
    counts = {k: len(squares[k]) for k in sorted(squares)}
    (dest / "index.json").write_text(json.dumps({"squares": counts}, separators=(",", ":")), encoding="utf-8")
    if info:
        (dest / "info").mkdir()
        for key, ps in by_square(info).items():
            (dest / "info" / f"{key}.json").write_text(
                json.dumps({"cameras": ps}, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    return counts


def main(argv: list[str]) -> int:
    if len(argv) == 3 and argv[0] == "squares":
        beside = Path(argv[1]).with_name(INFO)
        info = json.loads(beside.read_text(encoding="utf-8"))["cameras"] if beside.exists() else None
        counts = write_squares(json.loads(Path(argv[1]).read_text(encoding="utf-8"))["cameras"], Path(argv[2]), info)
        print(f"{sum(counts.values())} cameras in {len(counts)} squares -> {argv[2]}")
        return 0
    if len(argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    points, info = read(Path(argv[0]))
    doc = {
        "generated": dt.date.today().isoformat(),
        "source": "OpenStreetMap contributors (ODbL), mapped with DeFlock (deflock.org)",
        "cameras": points,
    }
    Path(argv[1]).write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
    Path(argv[1]).with_name(INFO).write_text(
        json.dumps({"cameras": info}, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"{len(points)} cameras, {sum(len(p) > 2 for p in points)} with a direction -> {argv[1]}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
