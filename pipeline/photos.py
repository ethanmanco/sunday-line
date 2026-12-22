"""Does a road that needs a check look like gravel from the air? (plan 12.7)

    python -m pipeline.photos fetch --out E:/sunday-line-data/out
    python -m pipeline.photos score --out E:/sunday-line-data/out
    python -m pipeline.photos apply --out E:/sunday-line-data/out [--states tx,la]

A separate pass over finished exports, like Scenic. It can warn, never approve:
see plan 12.7 for how often it is right.

`fetch` reads small clips of USDA NAIP aerial photos (public domain, through
the USGS) along two kinds of road: the ones that need a check, score well and
have no surface on the map, and roads nearby whose surface is on the map, to
learn from. A clip is turned so the road runs up it, and only the color at each
distance across the road is kept. The photos are never saved. It can be stopped
and started again.

`score` learns from the known roads and gives each waiting road a chance of
gravel, from the photos and from what the map and federal data say about the
road (plan 76). `apply` puts "looks like gravel in aerial photos (needs a check)" first
on waiting roads that are sure enough, and the Bounties list shows those last.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from .config import DATA_DIR
from .files import write_text
from .moves import carried
from .net import USER_AGENT, use_system_certs
from .rules import BACK_ROAD, is_short
from .units import M_PER_DEG_LAT

NAIP = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage"
POINTS = 6
HALF_M = 24.0      # a clip reaches this far from the road each way
SIZE = 64          # pixels a side, so 0.75 m each
ACROSS_M = 16      # kept: every meter from 16 m left of the line to 16 m right
ALONG_M = 12.0     # averaged over this far up and down the road
MIN_SCORE = 60     # waiting roads looked at; --min-score 54 widens it (13.7)
MIN_DRIVERS = 70   # driver's roads nobody measured are read from here up (plan 20); --min-drivers changes it
M_PER_DEG = M_PER_DEG_LAT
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


def pick(feats: list[dict], waiting: set[str], rng: random.Random,
         have: dict[int, int] | None = None, read: set[str] | None = None) -> list[dict]:
    """One state's roads to look at: every waiting road, and nearby ones to learn from.

    `have` counts the roads to learn from already read, by surface, and `read`
    names them: a later, wider run tops each up to its share instead of
    picking a whole new set (13.7)."""
    have, read = have or {}, read or set()
    jobs = []
    where = np.array([f["properties"]["mid"] for f in feats if f["properties"]["id"] in waiting] or [[0, 0]], float)
    learn: dict[int, list] = {0: [], 1: []}
    for f in feats:
        p = f["properties"]
        row = {"id": p["id"], "y": None, "wait": p["id"] in waiting, "mid": p["mid"], "line": f["geometry"]["coordinates"]}
        if row["wait"]:
            jobs.append(row)
        elif p.get("maintained_by") != "state" and p["id"] not in read and (y := surface_of(p)) is not None:
            x, lat = p["mid"]
            d = np.hypot((where[:, 0] - x) * math.cos(math.radians(lat)), where[:, 1] - lat).min()
            learn[y].append((d if waiting else rng.random(), {**row, "y": y}))
    share = min(LEARN_MAX, max(LEARN_MIN, round(len(waiting) * LEARN_PER_WAITING)))
    for y, rows in learn.items():
        want = max(0, share - have.get(y, 0))
        rows.sort(key=lambda r: r[0])
        # Half are the nearest to the waiting roads (same soil, same photos), half from all over.
        near, rest = rows[: want // 2], rows[want // 2:]
        rng.shuffle(rest)
        jobs += [r for _, r in near + rest[: want - len(near)]]
    return jobs


def waits(r: dict, untagged: set[str], min_score: int, min_drivers: int) -> bool:
    """A road the photos should read: no surface on the map, and either waiting in
    Needs a check, or on the driver's list with pavement nobody measured (plan 20:
    those were never read, so gravel-looking roads stayed on the list). A back road
    already waits for its surface, so reading it would change nothing."""
    if r["id"] not in untagged or r.get("checked"):
        return False
    if r["category"] == "unsure":
        return r["scores"]["overall"] >= min_score and BACK_ROAD not in r["excluded"]
    if r["category"] == "drivers":
        return r["scores"]["overall"] >= min_drivers and not (r.get("pavement") or {}).get("measured")
    return False


def all_jobs(out: Path, min_score: int = MIN_SCORE, before: list[dict] | None = None,
             min_drivers: int = MIN_DRIVERS) -> list[dict]:
    """`before`: rows already read (id, st, y, wait)."""
    rng = random.Random(127)
    have: dict[str, dict[int, int]] = {}
    read = set()
    for r in before or []:
        read.add(r["id"])
        if not r["wait"] and r["y"] is not None:
            have.setdefault(r["st"], {}).setdefault(r["y"], 0)
            have[r["st"]][r["y"]] += 1
    per = []
    for d in sorted(out.iterdir()):
        if not (d / "export.json").exists() or len(d.name) != 2:
            continue
        roads = json.loads((d / "export.json").read_text(encoding="utf-8"))["roads"]
        feats = json.loads((d / "candidates.geojson").read_text(encoding="utf-8"))["features"]
        untagged = {f["properties"]["id"] for f in feats if (f["properties"].get("surface_shares") or {}).get("untagged", 0) >= 0.5}
        waiting = {r["id"] for r in roads if waits(r, untagged, min_score, min_drivers)}
        rows = pick(feats, waiting, rng, have.get(d.name), read)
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


def fetch(out: Path, store: Path, workers: int, limit: int, min_score: int = MIN_SCORE, min_drivers: int = MIN_DRIVERS) -> int:
    store.parent.mkdir(parents=True, exist_ok=True)
    before = []
    if store.exists():
        for line in store.read_text(encoding="utf-8").splitlines():
            try:
                r = json.loads(line)
            except json.JSONDecodeError:
                continue  # cut off mid-line by a stop
            before.append({k: r.get(k) for k in ("id", "st", "y", "wait")})
    done = {r["id"] for r in before}
    jobs = [j for j in all_jobs(out, min_score, before, min_drivers) if j["id"] not in done]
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

# Reading the profiles (12.7). Measured 2026-12-01 on about 7,000 roads the map
# knows, judged on 0.2 degree squares the model never saw: plan 12.7 has the numbers.
CUT = 0.7          # a road this sure or more is flagged (0.8 before plan 76, on the photos alone)
CUTS = (0.7, 0.75, 0.8, 0.85, 0.9)  # a state uses the lowest of these...
MIN_RIGHT = 0.85   # ...where its gravel calls are right this often, or none
REASON = "looks like gravel in aerial photos (needs a check)"
SQUARE_DEG = 0.2   # roads in one square share soil and photo flights, so they're judged together
NEIGHBORS = 8
WIDTH = 2 * ACROSS_M + 1


def point_features(p: dict) -> dict:
    """What one spot's profile says about the road and what's beside it."""
    r, g, b, n = np.array(p["c"], float)
    sd = np.array(p["sd"], float)
    br = (r + g + b) / 3
    nd = (n - r) / (n + r + 1e-6)  # plant cover: high on grass and trees, low on gravel and pavement
    # The road: the least green 5 m within 9 m of the line, nearer ones a little preferred.
    cs = np.arange(-ACROSS_M, ACROSS_M + 1)[2:-2]
    s = np.convolve(nd, np.ones(5) / 5, "valid") + 0.004 * np.abs(cs)
    s[np.abs(cs) > 9] = 9
    o = int(cs[s.argmin()])
    i = o + ACROSS_M
    core = slice(i - 2, i + 3)
    side = np.r_[max(0, i - 8):max(1, i - 4), min(WIDTH - 1, i + 5):min(WIDTH, i + 9)]  # shoulders
    far = np.r_[0:max(1, i - 9), min(WIDTH - 1, i + 10):WIDTH]

    def c(v):
        return v[core].mean()

    f = {"br": c(br), "rb": c(r - b), "gb": c(g - b), "rg": c(r - g), "nd": c(nd), "ni": c(n), "sd": c(sd),
         "dbr": c(br) - br[side].mean(), "drb": c(r - b) - (r - b)[side].mean(), "dnd": c(nd) - nd[side].mean(),
         "fbr": c(br) - br[far].mean(), "frb": c(r - b) - (r - b)[far].mean(),
         "w": float((nd[max(0, i - 8):i + 9] < c(nd) + 0.08).sum()), "cedge": br[i] - (br[i - 2] + br[i + 2]) / 2,
         "cnt": br[core].max() - br[core].min(), "ni_r": c(n / (r + 1)), "b_share": c(b / (r + g + b + 1)),
         "g_share": c(g / (r + g + b + 1)), "off": float(abs(o)), "shb": br[side].mean(), "shrb": (r - b)[side].mean(),
         "srb": (r - b)[side].mean() / (br[side].mean() + 1)}
    f["rbn"] = f["rb"] / (f["br"] + 1)
    f["dark"] = float(f["br"] < 45 or f["nd"] > 0.2)  # shade, water or trees over the road
    return f


N_POINT = 24  # values from point_features


def road_features(pts: list) -> list[float] | None:
    """One road's numbers, from its spots that aren't dark. None with fewer than 2 photos."""
    ps = [point_features(p) for p in pts if p]
    if len(ps) < 2:
        return None
    good = [p for p in ps if not p["dark"]] or ps
    v = [float(np.median([p[k] for p in good])) for k in ps[0]]
    for k in ("br", "rb", "rbn", "dbr", "sd", "nd"):
        v += [float(np.percentile([p[k] for p in good], q)) for q in (15, 85)]
    return v + [len(good) / POINTS]


def squares(mid: np.ndarray) -> np.ndarray:
    sq = np.floor(mid / SQUARE_DEG).astype(np.int64)
    return sq[:, 0] * 100_000 + sq[:, 1]


def with_neighbors(X: np.ndarray, y: np.ndarray, mid: np.ndarray) -> np.ndarray:
    """Adds how each road differs from the nearest known gravel and paved roads
    outside its own square. y: 1 gravel, 0 paved, -1 unknown."""
    sq = squares(mid)
    cos = np.cos(np.radians(mid[:, 1]))
    rows = []
    for i in range(len(X)):
        d = np.hypot((mid[:, 0] - mid[i, 0]) * cos[i], mid[:, 1] - mid[i, 1])
        d[sq == sq[i]] = np.inf
        row = []
        for c in (0, 1):
            j = np.where(y == c)[0]
            j = j[d[j].argsort()[:NEIGHBORS]]
            row += list(X[i, :N_POINT] - np.median(X[j, :N_POINT], axis=0))
        rows.append(row)
    return np.hstack([X, np.array(rows).reshape(len(X), -1)])


def models() -> list:
    from sklearn.ensemble import ExtraTreesClassifier, HistGradientBoostingClassifier
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    return [make_pipeline(StandardScaler(), LogisticRegression(max_iter=3000, C=0.1)),
            HistGradientBoostingClassifier(max_iter=200, learning_rate=0.05, max_leaf_nodes=12, l2_regularization=2, random_state=1),
            ExtraTreesClassifier(500, min_samples_leaf=3, max_features=0.3, random_state=1, n_jobs=8)]


def chance(train: np.ndarray, y: np.ndarray, test: np.ndarray) -> np.ndarray:
    """Chance of gravel: the three models' average. Trained on half gravel, half paved."""
    return np.mean([m.fit(train, y).predict_proba(test)[:, 1] for m in models()], axis=0)


HIGHWAYS = ("primary", "secondary", "tertiary", "unclassified", "residential", "service")
OWNERS = ("state", "county", "town", "city")
FOREST = re.compile(r"\b(FS|FR|NF|NFR|BLM|Forest (Service )?R)")


def facts(p: dict) -> list[float]:
    """What the map and federal data say about a road that tells gravel from paved:
    its class, who keeps it, traffic, homes, its name and number, and the land (plan 76)."""
    hw, own, sc = p.get("highway") or "", p.get("maintained_by"), p.get("scenery") or {}
    name = f"{p.get('osm_name') or ''} {p.get('ref') or ''}"
    aadt = p.get("traffic_aadt")
    return [*(float(hw.startswith(h)) for h in HIGHWAYS), *(float(own == o) for o in OWNERS), float(own is None),
            float(aadt is not None), math.log1p(aadt or 0), math.log1p(p.get("homes_per_km") or 0),
            math.log1p(1000 * (p.get("built_share") or 0)), float(bool(FOREST.search(name))), float(bool(p.get("ref"))),
            float(bool(p.get("osm_name"))), math.log(max(1, p.get("length_m") or 1)), float(p.get("curve_m_per_km") or 0),
            float(sc.get("forest") or 0), float(sc.get("protected") or 0), float(p.get("elev_max_m") or 0),
            float((p.get("interruptions") or {}).get("per_km") or 0)]


def read_facts(out: Path, ids: set[str]) -> dict[str, tuple[list[float], float]]:
    """Road ID -> its facts and its length, for the roads that were read. A road
    whose ID changed since then is found by its new one."""
    now = carried({i: i for i in ids})  # today's ID -> the ID it was read under
    found = {}
    for d in sorted(out.iterdir()):
        path = d / "candidates.geojson"
        if len(d.name) != 2 or not path.exists():
            continue
        for f in json.loads(path.read_text(encoding="utf-8"))["features"]:
            p = f["properties"]
            if (old := now.get(p["id"])) is not None:
                found[old] = (facts(p), p.get("length_m") or 0)
    return found


def state_cut(oof: np.ndarray, y: np.ndarray) -> float | None:
    """The lowest cut where this state's gravel calls are right often enough, or None."""
    for c in CUTS:
        f = oof >= c
        if f.any() and y[f].mean() >= MIN_RIGHT:
            return c
    return None


def read_store(store: Path) -> list[dict]:
    rows = []
    for line in store.read_text(encoding="utf-8").splitlines():
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return rows


def share_in(p: np.ndarray, oof: np.ndarray, y: np.ndarray) -> float:
    """The likely share of gravel among roads scored p, from how the scores
    behaved on known roads (calibrated, then the prior adjusted until it settles)."""
    from sklearn.isotonic import IsotonicRegression

    cal = IsotonicRegression(out_of_bounds="clip", y_min=0.001, y_max=0.999).fit(oof, y).predict(p)
    pi = 0.5
    for _ in range(200):
        pi = float((pi * cal / (pi * cal + (1 - pi) * (1 - cal))).mean())
    return pi


def score(store: Path, dest: Path, out: Path) -> int:
    from sklearn.model_selection import StratifiedGroupKFold

    rows, X, W = [], [], []
    read = read_store(store)
    known_facts = read_facts(out, {r["id"] for r in read})
    for r in read:
        if r["id"] in known_facts and (v := road_features(r["pts"])) is not None:
            rows.append(r)
            X.append(v)
            W.append(known_facts[r["id"]][0])
    if len(rows) < 0.8 * len(read):  # the wrong folder, or IDs nothing followed
        raise SystemExit(f"Only {len(rows)} of {len(read)} roads with photos are in {out}. Nothing was written.")
    y = np.array([-1 if r["y"] is None else r["y"] for r in rows])
    st = np.array([r["st"] for r in rows])
    mid = np.array([r["mid"] for r in rows], float)
    X = np.hstack([with_neighbors(np.array(X), y, mid), np.array(W, float)])
    known = y >= 0
    XL, yL, stL = X[known], y[known], st[known]
    oof = np.zeros(len(yL))
    for a, b in StratifiedGroupKFold(5, shuffle=True, random_state=1).split(XL, yL, squares(mid[known])):
        oof[b] = chance(XL[a], yL[a], XL[b])
    print(f"{len(rows)} roads with photos, {known.sum()} known ({yL.sum()} gravel). Judged on squares it never saw:")
    use = {}
    big = [s for s in sorted(set(stL)) if min((yL[stL == s] == 0).sum(), (yL[stL == s] == 1).sum()) >= 40]
    for s in big + ["others"]:
        m = np.isin(stL, big, invert=True) if s == "others" else stL == s
        use[s] = state_cut(oof[m], yL[m])
        f = m & (oof >= (use[s] or CUT))
        right = yL[f].mean() if f.any() else 0.0
        caught = (f & (yL == 1)).sum() / max(1, (m & (yL == 1)).sum())
        print(f"  {s}: {m.sum()} roads, gravel calls right {100 * right:.0f}%, catching {100 * caught:.0f}%"
              + (f" at {use[s]}" if use[s] else " (not used)"))
    p = chance(XL, yL, X[~known])
    pi = share_in(p, oof, yL)
    f = oof >= CUT
    odds = yL[f].mean() / (1 - yL[f].mean()) * pi / (1 - pi)
    waiting = [r for r, k in zip(rows, known) if not k]
    # A state with a higher cut leaves out the roads between: the file has one cut for all.
    cut = [use[r["st"] if r["st"] in big else "others"] for r in waiting]
    sure = {r["id"]: round(float(q), 3) for r, q, c in zip(waiting, p, cut) if c and (q >= c or q < CUT)}
    # Flagged short roads leave the data (rules.too_short), so nobody has to look for them (check --moved).
    short = sorted(i for i, q in sure.items() if q >= CUT and is_short({"length_m": known_facts[i][1]}))
    print(f"{len(p)} waiting roads, likely {100 * pi:.0f}% gravel. {sum(q >= CUT for q in sure.values())} flagged at {CUT}, "
          f"likely right about {100 * odds / (1 + odds):.0f}% of the time.")
    write_text(dest, json.dumps({"cut": CUT, "scores": sure, "short": short}, separators=(",", ":")))
    return 0


def flag(data: dict, scores: dict[str, float]) -> int:
    """Marks the roads that look like gravel and need a check. A person's check
    always wins. A driver's road counts too when nobody measured its pavement
    (2026-12-04: once unmeasured roads could pass on their state's expected
    score, 3,054 roads that look like gravel, 1,696 in Texas, passed). A road
    measured paved keeps its place. Running it again gives the same result."""
    n = 0
    for r in data["roads"]:
        ex = [e for e in r["excluded"] if e != REASON]
        looks = not r.get("checked") and scores.get(r["id"], 0) >= CUT
        if looks and (r["category"] == "unsure" or (r["category"] == "drivers" and not (r.get("pavement") or {}).get("measured"))):
            ex.insert(0, REASON)  # first, so it's the reason shown
            r["category"] = "unsure"
            n += 1
        elif r["category"] == "unsure" and not ex and not r.get("checked"):
            r["category"] = "drivers"  # only the photo held it back, and the photo no longer does
        r["excluded"] = ex
    return n


def apply(out: Path, scores_file: Path, states: list[str]) -> int:
    # A photo note follows a road to its new ID when it's mostly the same road.
    scores = carried(json.loads(scores_file.read_text(encoding="utf-8"))["scores"])
    for st in states or sorted(d.name for d in out.iterdir() if (d / "export.json").exists() and len(d.name) == 2):
        path = out / st / "export.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        n = flag(data, scores)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
        os.replace(tmp, path)
        print(f"{st}: {n} roads flagged", flush=True)
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["fetch", "score", "apply"])
    ap.add_argument("--out", type=Path, default=DATA_DIR / "out")
    ap.add_argument("--store", type=Path, default=DATA_DIR / "raw" / "naip" / "profiles.jsonl")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--scores", type=Path, default=DATA_DIR / "raw" / "naip" / "gravel_scores.json")
    ap.add_argument("--states", default="")
    ap.add_argument("--min-score", type=int, default=MIN_SCORE)
    ap.add_argument("--min-drivers", type=int, default=MIN_DRIVERS)
    args = ap.parse_args()
    if args.cmd == "score":
        return score(args.store, args.scores, args.out)
    if args.cmd == "apply":
        return apply(args.out, args.scores, [s for s in args.states.split(",") if s])
    use_system_certs()
    return fetch(args.out, args.store, args.workers, args.limit, args.min_score, args.min_drivers)


if __name__ == "__main__":
    sys.exit(main())
