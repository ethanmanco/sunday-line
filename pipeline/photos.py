"""Does a road that needs a check look like gravel from the air? (plan 12.7)

    python -m pipeline.photos fetch --out E:/sunday-line-data/out

A separate pass over finished exports, like Scenic. It can warn, never approve:
see plan 12.7 for how often it is right.

`fetch` reads small clips of USDA NAIP aerial photos (public domain, through
the USGS) along two kinds of road: the ones that need a check, score well and
have no surface on the map, and roads nearby whose surface is on the map, to
learn from. A clip is turned so the road runs up it, and only the color at each
distance across the road is kept. The photos are never saved. It can be stopped
and started again.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from .config import DATA_DIR

NAIP = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage"
POINTS = 6
HALF_M = 24.0      # a clip reaches this far from the road each way
SIZE = 64          # pixels a side, so 0.75 m each
ACROSS_M = 16      # kept: every meter from 16 m left of the line to 16 m right
ALONG_M = 12.0     # averaged over this far up and down the road
MIN_SCORE = 60
M_PER_DEG = 111_320.0
# Roads to learn from, per surface and state: more where more roads wait.
LEARN_MIN, LEARN_MAX, LEARN_PER_WAITING = 60, 600, 0.6


def along(coords: list, n: int = POINTS) -> list[tuple[float, float, float]]:
    """n spots on a line, as (lon, lat, direction in radians from north, clockwise). The ends are skipped: junctions."""
    c = np.array(coords, float)
    k = math.cos(math.radians(c[0, 1]))
    seg = np.hypot(np.diff(c[:, 0]) * k, np.diff(c[:, 1]))
    keep = np.concatenate([[True], seg > 0])
    c, seg = c[keep], seg[seg > 0]
    if not len(seg):
        return []
    cum = np.concatenate([[0], np.cumsum(seg)])
    d = np.linspace(cum[-1] * 0.08, cum[-1] * 0.92, n)

    def at(x):
        x = np.clip(x, 0, cum[-1])
        return np.interp(x, cum, c[:, 0]), np.interp(x, cum, c[:, 1])

    step = 8 / M_PER_DEG  # direction over 8 m each way, so one odd vertex doesn't turn it
    (x, y), (x0, y0), (x1, y1) = at(d), at(d - step), at(d + step)
    way = np.arctan2((x1 - x0) * k, y1 - y0)
    return [(float(a), float(b), float(w)) for a, b, w in zip(x, y, way)]


def profile(a: np.ndarray, way: float) -> dict:
    """Color across the road. `a`: red, green, blue, infrared, north up, centered
    on the road. For each meter across (left to right, facing along the road):
    the middle value of each band, and how much brightness varies along it."""
    off = np.arange(-ACROSS_M, ACROSS_M + 1, dtype=float)
    run = np.arange(-ALONG_M, ALONG_M + 0.1, 0.75)
    sin, cos = math.sin(way), math.cos(way)
    o, r = np.meshgrid(off, run, indexing="ij")
    east, north = r * sin + o * cos, r * cos - o * sin
    px = 2 * HALF_M / SIZE
    col = np.clip(np.floor((east + HALF_M) / px).astype(int), 0, SIZE - 1)
    row = np.clip(np.floor((HALF_M - north) / px).astype(int), 0, SIZE - 1)
    v = a[:, row, col]  # band, across, along
    mid = np.median(v, axis=2)
    sd = v[:3].mean(axis=0).std(axis=1)
    return {"c": mid.round().astype(int).tolist(), "sd": sd.round(1).tolist()}


def empty(a: np.ndarray) -> bool:
    """No photo here: the service answers with one flat color."""
    return bool(a.max() == a.min())


def fetch_clip(lon: float, lat: float) -> np.ndarray | str:
    """The clip, or why there isn't one: "none" (no photo here) or "failed" (worth asking again)."""
    import rasterio

    dy = HALF_M / M_PER_DEG
    dx = dy / math.cos(math.radians(lat))
    q = urllib.parse.urlencode(dict(
        bbox=f"{lon - dx:.7f},{lat - dy:.7f},{lon + dx:.7f},{lat + dy:.7f}", bboxSR=4326, size=f"{SIZE},{SIZE}",
        format="tiff", pixelType="U8", compression="LZ77", interpolation="RSP_BilinearInterpolation", f="image"))
    from .fetch import USER_AGENT

    for attempt in range(5):
        try:
            req = urllib.request.Request(f"{NAIP}?{q}", headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=60) as resp:
                body = resp.read()
            with rasterio.MemoryFile(body) as mem, mem.open() as ds:
                a = ds.read().astype(np.float32)
            if a.shape != (4, SIZE, SIZE) or empty(a):
                return "none"
            return a
        except (OSError, urllib.error.URLError, rasterio.errors.RasterioError):
            time.sleep(4 * 2 ** attempt)
    return "failed"


def surface_of(p: dict) -> int | None:
    """1 gravel, 0 paved, None if the map doesn't say."""
    s = p.get("surface_shares") or {}
    if s.get("unpaved", 0) >= 0.8:
        return 1
    if s.get("paved", 0) >= 0.8:
        return 0
    return None


def pick(feats: list[dict], waiting: set[str], rng: random.Random) -> list[dict]:
    """One state's roads to look at: every waiting road, and nearby ones to learn from."""
    jobs = []
    where = np.array([f["properties"]["mid"] for f in feats if f["properties"]["id"] in waiting] or [[0, 0]], float)
    learn: dict[int, list] = {0: [], 1: []}
    for f in feats:
        p = f["properties"]
        row = {"id": p["id"], "y": None, "wait": p["id"] in waiting, "mid": p["mid"], "line": f["geometry"]["coordinates"]}
        if row["wait"]:
            jobs.append(row)
        elif p.get("maintained_by") != "state" and (y := surface_of(p)) is not None:
            x, lat = p["mid"]
            d = np.hypot((where[:, 0] - x) * math.cos(math.radians(lat)), where[:, 1] - lat).min()
            learn[y].append((d if waiting else rng.random(), {**row, "y": y}))
    want = min(LEARN_MAX, max(LEARN_MIN, round(len(waiting) * LEARN_PER_WAITING)))
    for rows in learn.values():
        rows.sort(key=lambda r: r[0])
        # Half are the nearest to the waiting roads (same soil, same photos), half from all over.
        near, rest = rows[: want // 2], rows[want // 2:]
        rng.shuffle(rest)
        jobs += [r for _, r in near + rest[: want - len(near)]]
    return jobs


def all_jobs(out: Path) -> list[dict]:
    rng = random.Random(127)
    per = []
    for d in sorted(out.iterdir()):
        if not (d / "export.json").exists() or len(d.name) != 2:
            continue
        roads = json.loads((d / "export.json").read_text(encoding="utf-8"))["roads"]
        feats = json.loads((d / "candidates.geojson").read_text(encoding="utf-8"))["features"]
        untagged = {f["properties"]["id"] for f in feats if (f["properties"].get("surface_shares") or {}).get("untagged", 0) >= 0.5}
        waiting = {r["id"] for r in roads if r["category"] == "unsure" and r["scores"]["overall"] >= MIN_SCORE and r["id"] in untagged}
        rows = pick(feats, waiting, rng)
        rng.shuffle(rows)
        n = len(rows)
        # Every state a share at a time, so the reading can be judged before it ends. Roads to learn from first.
        per += [((r["wait"], (i + rng.random()) / n), {**r, "st": d.name}) for i, r in enumerate(rows)]
    per.sort(key=lambda x: x[0])
    seen, jobs = set(), []
    for _, r in per:
        if r["id"] not in seen:  # border roads are in two states
            seen.add(r["id"])
            jobs.append(r)
    return jobs


def fetch(out: Path, store: Path, workers: int, limit: int) -> int:
    store.parent.mkdir(parents=True, exist_ok=True)
    done = set()
    if store.exists():
        for line in store.read_text(encoding="utf-8").splitlines():
            try:
                done.add(json.loads(line)["id"])
            except json.JSONDecodeError:
                continue  # cut off mid-line by a stop
    jobs = [j for j in all_jobs(out) if j["id"] not in done]
    if limit:
        jobs = jobs[:limit]
    print(f"{len(jobs)} roads to read ({sum(j['wait'] for j in jobs)} waiting), {len(done)} read before", flush=True)

    def one(job: dict) -> dict | None:
        pts = []
        for lon, lat, way in along(job["line"]):
            a = fetch_clip(lon, lat)
            if isinstance(a, str):
                if a == "failed":
                    return None  # left out of the file, so the next run asks again
                pts.append(None)
            else:
                pts.append(profile(a, way))
        return {k: job[k] for k in ("id", "st", "y", "wait", "mid")} | {"pts": pts}

    t0, n, failed, in_a_row = time.time(), 0, 0, 0
    with ThreadPoolExecutor(workers) as ex, store.open("a", encoding="utf-8") as f:
        f.write("\n")  # a cut-off last line stays its own line
        for start in range(0, len(jobs), 200):
            for rec in ex.map(one, jobs[start:start + 200]):
                n += 1
                if rec is None:
                    failed += 1
                    in_a_row += 1
                    if in_a_row >= 25:
                        print("25 roads failed in a row: the photo service looks down. Run this again later.", flush=True)
                        ex.shutdown(cancel_futures=True)
                        return 1
                    continue
                in_a_row = 0
                f.write(json.dumps(rec, separators=(",", ":")) + "\n")
            f.flush()
            os.fsync(f.fileno())
            rate = n / (time.time() - t0)
            print(f"{time.strftime('%H:%M')} {n} of {len(jobs)} roads, {failed} failed, {rate * POINTS:.1f} clips/s, "
                  f"about {(len(jobs) - n) / rate / 3600:.1f} h left", flush=True)
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["fetch"])
    ap.add_argument("--out", type=Path, default=DATA_DIR / "out")
    ap.add_argument("--store", type=Path, default=DATA_DIR / "raw" / "naip" / "profiles.jsonl")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()
    try:
        import truststore

        truststore.inject_into_ssl()
    except ImportError:  # pragma: no cover
        pass
    return fetch(args.out, args.store, args.workers, args.limit)


if __name__ == "__main__":
    sys.exit(main())
