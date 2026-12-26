"""Pavement ratings from states' own road surveys (plan 165).

    python -m pipeline.surveys fetch                 every state [pavement_surveys] turns on
    python -m pipeline.surveys fetch --state Ohio

Federal data measured the pavement on only 9% of driver's roads (December 2026).
Several states publish their own surveys, and those cover far more: North
Carolina rates nearly every road it keeps, down to the small secondary roads.

A survey only fills in roads federal data didn't measure. Each one is put on our
0 to 100 scale so that the state's own "poor" line lands on 55, the line under
which a road leaves the driver's list for rough pavement, and its "good" line on
80, where we say smooth. A road is dropped as rough only when its own state
rates it poor. States that publish roughness (IRI) use the federal curve.

South Carolina calls half its roads poor, meaning they need rebuilding. On roads
measured both ways its 2.2 out of 5 is where our federal score reaches 55, so
that is its line here, and the page shows the state's number instead of a word.
Its survey is from 2022, so stretches it has listed for paving since are left out.

Virginia's survey is ready but off: its terms say the data is for the state's
own business, so it needs VDOT's permission first.
"""
from __future__ import annotations

import argparse
import gzip
import json
import time
import urllib.parse
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

import numpy as np
import shapely
from shapely.strtree import STRtree

from .config import DATA_DIR, load_scoring
from .files import replace_when_done
from .net import USER_AGENT, use_system_certs

MATCH_M = 18.0      # survey lines are drawn a little off the map's
SAME_WAY = 0.45     # sine of the widest angle between the two (about 27 degrees), so a side road isn't matched
PAGE = 1000

GFP = ("good", "fair", "poor")


@dataclass(frozen=True)
class Survey:
    layers: tuple[str, ...]
    value: str                       # the field with the rating
    curve: tuple | None              # state's scale -> ours; None: roughness (IRI), on the federal curve
    year: str | int | None = None    # a field, or one year for the whole survey; None: the state doesn't say
    words: dict | None = None        # ratings given as words, as numbers
    say: tuple[str, str, str] = GFP  # at or over 80, at or over 55, under 55
    out_of: int | None = None        # show the number instead of a word
    also: tuple[str, ...] = ()


_MO = "https://mapping.modot.mo.gov/server/rest/services/"
_OH = "https://tims.dot.state.oh.us/ags/rest/services/Roadway_Information/"
_SC = "https://smpesri.scdot.org/arcgis/rest/services/Hosted/"

SURVEYS: dict[str, Survey] = {
    "North Carolina": Survey(
        ("https://gis11.services.ncdot.gov/arcgis/rest/services/NCDOT_PMS_Network_Master_PCS/MapServer/0",),
        "RTG_NBR", ((0, 40, 60, 80, 100), (0, 25, 55, 80, 100)), year="PCS_SRVY_YR"),
    "Ohio": Survey(
        (_OH + "PCR_State/MapServer/0", _OH + "PCR_Local/MapServer/0"),
        "PCR_NBR", ((0, 40, 55, 75, 100), (0, 25, 55, 80, 100)), year="RATED_DATE"),
    "Missouri": Survey(
        (_MO + "LowVolumeRouteConditionCG/MapServer/0", _MO + "MinorRouteConditionCG/MapServer/0",
         _MO + "MajorRoutesConditionCG/MapServer/7"),
        "TRACKER_CONDITION", ((0, 1), (45, 85)), words={"GOOD": 1, "NOT GOOD": 0},
        say=("good", "good on part of it", "not good")),
    "Washington": Survey(
        ("https://data.wsdot.wa.gov/arcgis/rest/services/Shared/PavementCondition/MapServer/0",),
        "GoodFairPoor", ((0, 1, 2, 3, 4), (15, 45, 65, 85, 95)),
        words={"VERY GOOD": 4, "GOOD": 3, "FAIR": 2, "POOR": 1, "VERY POOR": 0}),
    "South Carolina": Survey(
        (_SC + "Statewide_PQI_2022/FeatureServer/0",),
        "pqi", ((0, 1.5, 2.2, 3.35, 5), (0, 25, 55, 80, 100)), year=2022, out_of=5, also=("routelrs", "bmp", "emp")),
    "Tennessee": Survey(
        ("https://services2.arcgis.com/nf3p7v7Zy4fTOh6M/arcgis/rest/services/Pavement_Roughness/FeatureServer/0",),
        "IRI_AVERAGE", None, year="COLLECTION_YEAR"),
    "Kentucky": Survey(
        tuple(f"https://maps.kytc.ky.gov/arcgis/rest/services/Apps/PavementConditions_Ext_Prd/MapServer/{i}" for i in range(3)),
        "AVE_IRI", None, year="EVAL_DATE"),
    "Virginia": Survey(
        ("https://services.arcgis.com/p5v98VHDX9Atv3l7/arcgis/rest/services/VDOT_Pavement_Conditions_2026/FeatureServer/3",),
        "VA_CCI", ((0, 40, 60, 70, 90, 100), (0, 30, 55, 80, 92, 100)), year="EFF_YEAR"),
}

# South Carolina's paving lists since its 2022 survey: route and mileposts.
SC_PAVED_SINCE = (
    ("2022_Pavement_Improvement_Program", "routelrs", "beginningm", "endingmile"),
    ("Pavement_Projects_2023", "lrs", "beginningm", "endingmile"),
    ("PavementList2024", "route_lrs", "bmp", "emp"),
    ("Pavement_Improvement_Projects_in_Construction", "lrs", "bmp", "emp"),
)


def path(state: str):
    return DATA_DIR / "raw" / "surveys" / f"{state.lower().replace(' ', '_')}.json.gz"


def enabled() -> list[str]:
    return load_scoring().get("pavement_surveys", {}).get("states", [])


def to_score(survey: Survey, v: float, iri_curve) -> float:
    xs, ys = survey.curve or iri_curve
    return float(np.interp(v, xs, ys))


def number(survey: Survey, v) -> float | None:
    """The survey's rating as a number, or None when it didn't rate the piece."""
    if survey.words is not None:
        return survey.words.get(str(v or "").strip().upper())
    if v is None or v < 0 or (survey.curve is None and v == 0):  # -1: not rated; no road has a roughness of 0
        return None
    return float(v)


def year_of(survey: Survey, props: dict) -> int | None:
    if not isinstance(survey.year, str):
        return survey.year
    y = props.get(survey.year)
    if not y:
        return None
    return time.gmtime(y / 1000).tm_year if y > 1e10 else int(y)  # a date in milliseconds, or a year


def describe(survey: Survey, value: float, score: float, year: int | None) -> str:
    """'rated good by the state in 2026', for after 'state highway, '."""
    when = f" in {year}" if year else ""
    if survey.out_of:
        return f"scored {value:.1f} out of {survey.out_of} by the state{when}"
    k = 0 if score >= 80 else 1 if score >= 55 else 2
    if survey.curve is None:
        return f"measured {('smooth', 'fair', 'rough')[k]} by the state{when}"
    return f"rated {survey.say[k]} by the state{when}"


class SurveyIndex:
    """The survey pieces for one region, projected with `fwd`."""

    def __init__(self, states: list[str], on: list[str], fwd, iri_curve):
        self.iri_curve = iri_curve
        self.surveys: list[Survey] = []
        self.values: list[float] = []
        self.years: list[int | None] = []
        lines = []
        self.tree = None
        for st in states:
            if st not in on:
                continue
            if not path(st).exists():
                raise FileNotFoundError(f"{st}'s pavement survey is turned on but not downloaded: python -m pipeline.surveys fetch")
            for v, year, coords in json.loads(gzip.decompress(path(st).read_bytes())):
                x, y = fwd.transform(*np.asarray(coords, float).T)
                lines.append(np.column_stack([x, y]))
                self.values.append(v)
                self.years.append(year)
                self.surveys.append(SURVEYS[st])
        if lines:
            self.lines = shapely.linestrings(np.concatenate(lines), indices=np.repeat(np.arange(len(lines)), [len(a) for a in lines]))
            self.tree = STRtree(self.lines)
            print(f"  state pavement survey: {len(lines)} pieces ({', '.join(s for s in states if s in on)})")

    def __bool__(self) -> bool:
        return self.tree is not None

    def match(self, pxy: np.ndarray) -> list[int | None]:
        """For each segment of a road, the nearest survey piece running the same way."""
        out: list[int | None] = [None] * (len(pxy) - 1)
        if self.tree is None:
            return out
        mids = shapely.points((pxy[:-1] + pxy[1:]) / 2)
        i, j = self.tree.query(mids, predicate="dwithin", distance=MATCH_M)
        if not len(i):
            return out
        at = shapely.line_locate_point(self.lines[j], mids[i])
        a = shapely.get_coordinates(shapely.line_interpolate_point(self.lines[j], np.maximum(at - 8, 0)))
        b = shapely.get_coordinates(shapely.line_interpolate_point(self.lines[j], at + 8))
        d = np.diff(pxy, axis=0)[i]
        off = np.abs(np.sin(np.arctan2(*d.T) - np.arctan2(*(b - a).T)))
        dist = shapely.distance(self.lines[j], mids[i])
        for k in np.lexsort((j, dist)):  # nearest first, then file order, so a rebuild picks the same one
            if off[k] < SAME_WAY and out[i[k]] is None:
                out[i[k]] = int(j[k])
        return out

    def for_road(self, pxy: np.ndarray, seg_len: np.ndarray, enough: float) -> tuple[float, str] | None:
        """(score, wording) when the survey rated at least `enough` of the road, by length."""
        got = [(j, L) for j, L in zip(self.match(pxy), seg_len) if j is not None]
        rated = sum(L for _, L in got)
        if not rated or rated < enough * float(np.sum(seg_len)):
            return None
        survey = self.surveys[got[0][0]]
        got = [(j, L) for j, L in got if self.surveys[j] is survey]
        rated = sum(L for _, L in got)
        value = sum(self.values[j] * L for j, L in got) / rated
        score = sum(to_score(survey, self.values[j], self.iri_curve) * L for j, L in got) / rated
        years: Counter = Counter()
        for j, L in got:
            years[self.years[j]] += L
        return score, describe(survey, value, score, years.most_common(1)[0][0])


# ---------- download ---------------------------------------------------------

def _ask(url: str, tries: int = 5, **query) -> dict:
    """The server's JSON. ArcGIS reports errors inside a 200 reply, so those are retried too."""
    data = urllib.parse.urlencode({**query, "f": "json"}).encode()
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers={"User-Agent": USER_AGENT}), timeout=120) as r:
                d = json.load(r)
            if d.get("error"):
                raise ValueError(f"the server reported an error: {str(d['error'])[:200]}")
            return d
        except (OSError, ValueError) as e:
            print(f"  retry: {e}")
            if attempt < tries - 1:
                time.sleep(5 * 2 ** attempt)
    raise RuntimeError("the pavement survey didn't download; the saved one is unchanged")


def _layer(url: str, fields: list[str], geometry: bool = True) -> list[dict]:
    """Every record in a layer, checked against the server's own list of them."""
    listed = _ask(url + "/query", where="1=1", returnIdsOnly="true")
    oid, ids = listed["objectIdFieldName"], sorted(listed["objectIds"])
    size = min(PAGE, _ask(url).get("maxRecordCount") or PAGE)

    def page(start: int) -> list[dict]:
        part = ids[start:start + size]
        got = _ask(url + "/query", where=f"{oid}>={part[0]} AND {oid}<={part[-1]}", outFields=",".join(fields),
                   returnGeometry=str(geometry).lower(), outSR=4326).get("features", [])
        if len(got) != len(part):
            raise RuntimeError(f"{url}: {len(part)} records asked for but {len(got)} came; the saved survey is unchanged. Run it again.")
        return got

    with ThreadPoolExecutor(3) as pool:
        return [f for got in pool.map(page, range(0, len(ids), size)) for f in got]


def paved_since(piece: dict, projects: dict[str, list[tuple[float, float]]]) -> bool:
    """Half or more of this South Carolina piece is on a paving list newer than the survey."""
    a, b = sorted((piece.get("bmp") or 0.0, piece.get("emp") or 0.0))
    done = [(max(a, s), min(b, e)) for s, e in projects.get((piece.get("routelrs") or "")[:-1], ())]
    return b > a and max((e - s for s, e in done), default=0.0) >= 0.5 * (b - a)


def _sc_projects() -> dict[str, list[tuple[float, float]]]:
    out: dict[str, list] = {}
    for name, route, start, end in SC_PAVED_SINCE:
        for f in _layer(f"{_SC}{name}/FeatureServer/0", [route, start, end], geometry=False):
            p = f["attributes"]
            if p.get(route) and p.get(start) is not None and p.get(end) is not None:
                # The last letter is the direction; paving is listed once for both.
                out.setdefault(p[route].strip()[:-1], []).append(tuple(sorted((float(p[start]), float(p[end])))))
    return out


def fetch(state: str) -> None:
    survey = SURVEYS[state]
    use_system_certs()
    fields = [survey.value, *([survey.year] if isinstance(survey.year, str) else []), *survey.also]
    projects = _sc_projects() if state == "South Carolina" else {}
    out, seen, repaved = [], 0, 0
    for url in survey.layers:
        for f in _layer(url, fields):
            seen += 1
            p = f["attributes"]
            v = number(survey, p.get(survey.value))
            if v is None:
                continue
            if projects and paved_since(p, projects):
                repaved += 1
                continue
            for line in (f.get("geometry") or {}).get("paths", []):
                if len(line) >= 2:
                    out.append([v, year_of(survey, p), [[round(c[0], 5), round(c[1], 5)] for c in line]])
    if not out:
        raise RuntimeError(f"{state}: no rated pieces came down; the saved survey is unchanged")
    dest = path(state)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with replace_when_done(dest, "wb") as f:
        f.write(gzip.compress(json.dumps(out).encode(), mtime=0))
    print(f"{state}: {len(out)} rated pieces from {seen} records" + (f", {repaved} repaved since left out" if repaved else ""))


def fetch_missing(states: list[str]) -> None:
    for st in states:
        if st in enabled() and not path(st).exists():
            fetch(st)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["fetch"])
    ap.add_argument("--state", choices=sorted(SURVEYS))
    a = ap.parse_args()
    for one in [a.state] if a.state else enabled():
        fetch(one)
