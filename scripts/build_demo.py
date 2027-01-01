"""The road data behind the demo page (public/demo): run it after a rebuild.

    python scripts/build_demo.py

Writes roads.json (every driver's road, simplified, with five scores), names/<state>.txt
(loaded for a state when one of its roads is first picked) and dragon.json, and puts the
count in index.html. The pictures on the page are taken by hand from the app.
"""
import base64
import json
import math
import re
import shutil
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline.polyline import decode  # noqa: E402

US, DEMO = ROOT / "public/data/us", ROOT / "public/demo"
DRAGON, DRAGON_CELL = "be7cd41f5829", "35_-84"
SCORES = ("overall", "twisty", "speed", "scenic", "elevation")
METERS = 1 / 40075016  # one meter at the equator, in world widths
KEEP_M = 190  # how far a simplified road may stray


def mx(lon):
    return (lon + 180) / 360


def my(lat):
    return 0.5 - math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) / (2 * math.pi)


BOX = (mx(-126), my(50.2), mx(-66), my(21))


def inset(x, y, state):
    """Alaska and Hawaii, drawn below the Southwest."""
    if state == "Alaska":
        return mx(-119.5) + (x - mx(-152)) * 0.27, my(25.4) + (y - my(63.5)) * 0.27
    if state == "Hawaii":
        return mx(-108.6) + (x - mx(-157.5)) * 0.9, my(24.6) + (y - my(20.6)) * 0.9
    return x, y


def simplify(p, far):
    keep, todo = {0, len(p) - 1}, [(0, len(p) - 1)]
    while todo:
        a, b = todo.pop()
        (ax, ay), (bx, by) = p[a], p[b]
        dx, dy = bx - ax, by - ay
        size = math.hypot(dx, dy)
        most, at = 0.0, 0
        for i in range(a + 1, b):
            x, y = p[i][0] - ax, p[i][1] - ay
            d = abs(dx * y - dy * x) / size if size else math.hypot(x, y)
            if d > most:
                most, at = d, i
        if most > far:
            keep.add(at)
            todo += [(a, at), (at, b)]
    return [p[i] for i in sorted(keep)]


def grid(v, lo, hi):
    return max(0, min(65535, round((v - lo) / (hi - lo) * 65535)))


def main():
    nick = {}
    for n in json.loads((US / "nicknames.json").read_text("utf8"))["nicknames"]:
        for r in n["roads"]:
            nick.setdefault(r[0], n["names"][0])
    states, seen = defaultdict(list), set()
    for f in sorted((US / "map").glob("*.json")):
        for r in json.loads(f.read_text("utf8"))["roads"]:
            if r["category"] == "drivers" and r["id"] not in seen:
                seen.add(r["id"])
                states[r.get("state") or ""].append(r)

    # Each road's points follow the last one's, and only the steps are stored: most fit in a byte.
    counts, scores, steps, table = bytearray(), [bytearray() for _ in SCORES], bytearray(), []
    at = [0, 0]
    shutil.rmtree(DEMO / "names", ignore_errors=True)
    (DEMO / "names").mkdir()
    for state, roads in sorted(states.items()):
        code = re.sub(r"[^a-z]+", "-", state.lower()).strip("-") or "other"
        table.append([state, code, len(roads)])
        names = []
        for r in roads:
            line = decode(r["line"])
            far = KEEP_M * METERS / math.cos(math.radians(line[0][1]))
            pts = [inset(x, y, state) for x, y in simplify([(mx(a), my(b)) for a, b in line], far)]
            assert 2 <= len(pts) <= 255, r["id"]
            counts.append(len(pts))
            for s, k in zip(scores, SCORES):
                s.append(r["scores"][k])
            for p in pts:
                for k in (0, 1):
                    v = grid(p[k], BOX[k], BOX[k + 2])
                    d, at[k] = v - at[k], v
                    d = d * 2 if d >= 0 else -d * 2 - 1
                    while d > 127:
                        steps.append(d & 127 | 128)
                        d >>= 7
                    steps.append(d)
            name = nick.get(r["id"]) or r["name"].split(";")[0]
            names.append("|".join([name.replace("|", " "), r.get("near") or "", f"{r['length_m'] / 1609.344:.1f}", r["id"]]))
        (DEMO / "names" / f"{code}.txt").write_text("\n".join(names), "utf8", newline="\n")
    data = base64.b64encode(bytes(counts) + b"".join(scores) + bytes(steps)).decode()
    (DEMO / "roads.json").write_text(json.dumps({"states": table, "data": data}, separators=(",", ":")), "utf8")

    d = next(r for r in json.loads((US / "cells" / f"{DRAGON_CELL}.json").read_text("utf8"))["roads"] if r["id"] == DRAGON)
    dragon = {"box": BOX, "line": decode(d["line"]), "profile_ft": d["elevation"]["profile_ft"], "miles": round(d["length_m"] / 1609.344, 1)}
    (DEMO / "dragon.json").write_text(json.dumps(dragon, separators=(",", ":")), "utf8")

    page = DEMO / "index.html"
    html, n = re.subn(r"<h2>[\d,]+ roads to drive and ride</h2>", f"<h2>{len(seen):,} roads to drive and ride</h2>", page.read_text("utf8"))
    assert n == 1
    page.write_text(html, "utf8", newline="\n")
    print(f"{len(seen):,} roads, {sum(counts):,} points, {len(table)} states, Overall {min(scores[0])} to {max(scores[0])}")


if __name__ == "__main__":
    main()
