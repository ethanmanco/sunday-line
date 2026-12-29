"""Speed limits from states' own road data (plan 172).

    python -m pipeline.limits fetch                 every state [state_limits] turns on
    python -m pipeline.limits fetch --state Ohio

Three in four driver's roads had no posted limit anywhere we looked (December
2026). Some states publish the limit along each stretch of road; others publish
where their speed limit signs stand (pipeline/signs.py reads those).

These only fill in stretches with no limit in OpenStreetMap, from members, or in
federal data. A state's file often has filler in it, so each source keeps only
what was signed, ordered, or read off a sign:

  Ohio            its approved speed zones. Not its road inventory, which says 45
                  for nearly every township road and matches the signed zones there
                  only half the time.
  Pennsylvania    roads the state keeps. Its local roads all say 25. Its 55s match posted
                  signs less often than the rest, so they count as the legal limit.
  Tennessee       limits its crews noted while driving the roads. Its few 10s and 15s
                  are left out: nothing we have confirms them.
  Maine           posted limits, and the state's legal 45 where nothing is posted.
  North Carolina  every road the state keeps: limits set by ordinance, and the legal
                  55 (35 in towns) everywhere else. The file doesn't say which, so 55,
                  and 35 in a built-up place, are shown as the legal limit.
  Virginia        its speed zone and roadway records, which match posted limits 93 to 95% of
                  the time. The rest of its file (typed in by hand, bought, from crash
                  reports, or unlabeled) matches 12 to 76%, so it's left out. Its 55s are the
                  legal limit, and so may be a town's 25s. VDOT said yes to our using it
                  (email, 2026-12-29).

A legal limit is never called posted: the page says "state default".
"""
from __future__ import annotations

import argparse
import gzip
import json
from dataclasses import dataclass, field

import numpy as np
import shapely
from shapely.strtree import STRtree

from .arcgis import layer
from .config import DATA_DIR, load_scoring
from .files import replace_when_done
from .net import use_system_certs
from .score_parts import fhwa_limit, same_way

MATCH_M = 15.0   # the state's lines are drawn a little off the map's
GAP_M = 300.0    # a gap this short between two stretches with the same limit has that limit too


@dataclass(frozen=True)
class Source:
    url: str
    value: str
    credit: str                                  # who the page names
    where: str = "1=1"
    legal_if: tuple[str, str] | None = None      # (field, value) that marks a legal limit nobody posted
    legal: frozenset[int] = field(default_factory=frozenset)          # these values are legal limits, or may be
    legal_in_town: frozenset[int] = field(default_factory=frozenset)  # these too, in a built-up place
    newest: str | None = None                    # where records overlap, the latest by this field counts


SOURCES: dict[str, Source] = {
    "North Carolina": Source(
        "https://gis11.services.ncdot.gov/arcgis/rest/services/NCDOT_SpeedLimitQtr/MapServer/0", "SpeedLimit", "NCDOT",
        legal=frozenset({55}), legal_in_town=frozenset({35})),
    "Ohio": Source(
        "https://tims.dot.state.oh.us/ags/rest/services/Roadway_Information/Speed_Zones/MapServer/0", "APPROVED_SPEED", "Ohio DOT",
        where="STATUS_OF_REQUEST IN ('Approved','Active') AND WITHDRAWL_JOURNALIZATION_DT IS NULL AND WITHDRAWL_REMOVAL_DT IS NULL",
        newest="ESTAB_JOURNALIZATION_DT"),
    "Pennsylvania": Source(
        "https://gis.penndot.pa.gov/arcgis/rest/services/opendata/roadwayadmin/MapServer/0", "SPEED_LIMIT", "PennDOT",
        where="JURIS='1'", legal=frozenset({55})),
    "Tennessee": Source(
        "https://services2.arcgis.com/nf3p7v7Zy4fTOh6M/arcgis/rest/services/Road_Geometrics/FeatureServer/0", "SPD_LMT", "TDOT",
        where="SPD_LMT >= 20"),
    "Maine": Source(
        "https://services1.arcgis.com/RbMX0mRVOFNTdLzd/arcgis/rest/services/HSM_Rural_Segments/FeatureServer/19", "SPEED", "MaineDOT",
        legal_if=("SPEEDSRC", "Default")),
    "Virginia": Source(
        "https://services.arcgis.com/p5v98VHDX9Atv3l7/arcgis/rest/services/SpeedLimit_Sep26_gdb/FeatureServer/0", "SPEED_LIMIT", "VDOT",
        where="SPEED_LIMIT_SOURCE IN ('SPS','RNS')", legal=frozenset({55}), legal_in_town=frozenset({25})),
}


def path(state: str):
    return DATA_DIR / "raw" / "limits" / f"{state.lower().replace(' ', '_')}.json.gz"


def enabled() -> list[str]:
    return load_scoring().get("state_limits", {}).get("states", [])


def number(v) -> float | None:
    """A limit that looks real: 10 to 85, in fives."""
    v = fhwa_limit(v)
    return v if v is not None and v % 5 == 0 else None


def pieces(source: Source, records: list[dict]) -> list[list]:
    """[limit, 1 when it's a legal limit nobody posted, points] for each stretch."""
    if source.newest:
        records = sorted(records, key=lambda f: -(f["attributes"].get(source.newest) or 0))
    out = []
    for f in records:
        p = f["attributes"]
        v = number(p.get(source.value))
        if v is None:
            continue
        legal = int(bool(source.legal_if and p.get(source.legal_if[0]) == source.legal_if[1]))
        for line in (f.get("geometry") or {}).get("paths", []):
            if len(line) >= 2:
                out.append([v, legal, [[round(c[0], 5), round(c[1], 5)] for c in line]])
    return out


def bridge_gaps(got: list, seg_len: np.ndarray) -> list:
    """Fills a short gap between two stretches with the same limit."""
    out, last = list(got), None
    for i, g in enumerate(got):
        if g is None:
            continue
        if last is not None and i - last > 1 and got[last] == g and float(seg_len[last + 1:i].sum()) <= GAP_M:
            out[last + 1:i] = [g] * (i - last - 1)
        last = i
    return out


class LimitIndex:
    """The states' limits for one region, projected with `fwd`."""

    def __init__(self, states: list[str], on: list[str], fwd):
        self.values: list[tuple[float, bool]] = []
        self.sources: list[Source] = []
        self.tree = None
        lines = []
        for st in states:
            if st not in on:
                continue
            if not path(st).exists():
                raise FileNotFoundError(f"{st}'s speed limits are turned on but not downloaded: python -m pipeline.limits fetch")
            for v, legal, coords in json.loads(gzip.decompress(path(st).read_bytes())):
                x, y = fwd.transform(*np.asarray(coords, float).T)
                lines.append(np.column_stack([x, y]))
                self.values.append((v, bool(legal)))
                self.sources.append(SOURCES[st])
        if lines:
            self.lines = shapely.linestrings(np.concatenate(lines), indices=np.repeat(np.arange(len(lines)), [len(a) for a in lines]))
            self.tree = STRtree(self.lines)
            print(f"  state speed limits: {len(lines)} stretches ({', '.join(s for s in states if s in on)})")

    def __bool__(self) -> bool:
        return self.tree is not None

    def for_road(self, pxy: np.ndarray, seg_len: np.ndarray, in_town) -> list[tuple[float, bool, str] | None]:
        """(limit, legal but not posted, who says so) for each segment of a road."""
        if self.tree is None:
            return [None] * (len(pxy) - 1)
        got = []
        for j, town in zip(same_way(self.lines, self.tree, pxy, MATCH_M), in_town):
            if j is None:
                got.append(None)
                continue
            (v, legal), s = self.values[j], self.sources[j]
            got.append((v, legal or v in s.legal or bool(town and v in s.legal_in_town), s.credit))
        return bridge_gaps(got, seg_len)


def fetch(state: str) -> None:
    s = SOURCES[state]
    use_system_certs()
    fields = [s.value, *([s.legal_if[0]] if s.legal_if else []), *([s.newest] if s.newest else [])]
    records = layer(s.url, fields, s.where)
    out = pieces(s, records)
    if not out:
        raise RuntimeError(f"{state}: no limits came down; the saved ones are unchanged")
    dest = path(state)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with replace_when_done(dest, "wb") as f:
        f.write(gzip.compress(json.dumps(out).encode(), mtime=0))
    print(f"{state}: {len(out)} stretches from {len(records)} records")


def fetch_missing(states: list[str]) -> None:
    for st in states:
        if st in enabled() and not path(st).exists():
            fetch(st)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["fetch"])
    ap.add_argument("--state", choices=sorted(SOURCES))
    a = ap.parse_args()
    for one in [a.state] if a.state else enabled():
        fetch(one)
