"""License plate cameras for the map's camera layer (plan 53).

Reads an OpenStreetMap file (the US extract, or one already cut down to the
cameras) and writes cameras.json: every node tagged surveillance:type=ALPR, as
[lon, lat, direction...]. These are the cameras DeFlock volunteers map in
OpenStreetMap; only the place and the way each one faces are kept.

    python -m pipeline.cameras us-alpr.osm.pbf cameras.json
"""

from __future__ import annotations

import datetime as dt
import json
import re
import sys
from pathlib import Path

import osmium

CARDINAL = {
    "N": 0, "NNE": 22.5, "NE": 45, "ENE": 67.5, "E": 90, "ESE": 112.5, "SE": 135, "SSE": 157.5,
    "S": 180, "SSW": 202.5, "SW": 225, "WSW": 247.5, "W": 270, "WNW": 292.5, "NW": 315, "NNW": 337.5,
}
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

    def node(self, n) -> None:
        if n.tags.get("surveillance:type") != "ALPR" or not n.location.valid():
            return
        dirs = directions(n.tags.get("direction") or n.tags.get("camera:direction"))
        self.points.append([round(n.location.lon, 5), round(n.location.lat, 5), *dirs])


def read(path: Path) -> list[list[float | int]]:
    r = _Reader()
    r.apply_file(str(path))
    # A stable order, so an unchanged week makes an unchanged file.
    return sorted(r.points, key=lambda p: (p[1], p[0]))


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    points = read(Path(argv[0]))
    doc = {
        "generated": dt.date.today().isoformat(),
        "source": "OpenStreetMap contributors (ODbL), mapped with DeFlock (deflock.org)",
        "cameras": points,
    }
    Path(argv[1]).write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
    print(f"{len(points)} cameras, {sum(len(p) > 2 for p in points)} with a direction -> {argv[1]}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
