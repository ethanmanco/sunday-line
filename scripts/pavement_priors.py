"""Expected pavement scores for roads nobody has measured (plan 13.26).

    .venv/Scripts/python.exe scripts/pavement_priors.py

Federal road data (HPMS 2024, public domain) measures roughness (IRI) on most
state highways but rarely on county, parish, or city roads. This turns every
measured mile in the country into an expected Pavement score for each state,
owner (state, county, city), road class, and rural or urban setting, so an
unmeasured road gets what roads like it in its state measure, not a flat number.

  1. Each measured section's roughness becomes a score with the same curve the
     build uses on measured roads ([pavement] iri_curve in scoring.toml).
  2. National averages for each owner, class, and setting.
  3. A state's own roads pull that average toward what they measure: county and
     city roads follow how the state's highways compare to the nation (county
     roads track them closely across states), then the state's own measured
     county or city miles count in proportion to how many there are.

Writes pipeline/tables/pavement_priors.json (derived numbers only).
"""
from __future__ import annotations

import json
import sys
import tomllib
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))
from pipeline.config import STATE_CODES  # noqa: E402
from pipeline.hpms import FIPS  # noqa: E402
from pipeline.net import USER_AGENT, use_system_certs  # noqa: E402

use_system_certs()

OPEN_DATA = "https://data.transportation.gov/resource/42um-tgh5.json"
# Roughness buckets (in/mi) and the value each stands for.
BUCKETS = "case(iri<60,'a',iri<95,'b',iri<120,'c',iri<145,'d',iri<170,'e',iri<220,'f',iri<270,'g',true,'h')"
MID = {"a": 50, "b": 78, "c": 108, "d": 132, "e": 158, "f": 195, "g": 245, "h": 300}
OWNERS = {"1": "state", "2": "county", "3": "city", "4": "city"}
CLASSES = (3, 4, 5, 6, 7)
AREAS = ("rural", "urban")
# How closely county and city roads follow their state's highways (fit across states, damped).
FOLLOW = {"state": 0.0, "county": 0.8, "city": 0.35}
# Measured miles that count as much as the national average.
WEIGHT_MI = 300.0
# A national class with fewer measured miles than this is filled in from the class above.
MIN_NATIONAL_MI = 1000.0


def fetch() -> list[dict]:
    q = {
        "$select": f"stateid, ownership, f_system, case(urban_id='99999','rural',true,'urban') as area, {BUCKETS} as bucket, sum(sectionlength) as mi",
        "$where": "iri is not null AND iri>0 AND surface_type != '1' AND f_system in ('1','2','3','4','5','6','7')",
        "$group": "stateid, ownership, f_system, area, bucket",
        "$limit": 50000,
    }
    req = urllib.request.Request(OPEN_DATA + "?" + urllib.parse.urlencode(q), headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=900) as resp:
        return json.load(resp)


def main() -> None:
    cfg = tomllib.loads((REPO / "pipeline" / "scoring.toml").read_text(encoding="utf-8"))["pavement"]
    xs, ys = cfg["iri_curve"]
    score = lambda iri: float(np.interp(iri, xs, ys))  # noqa: E731
    name_of = {FIPS[code]: name for name, code in STATE_CODES.items() if code in FIPS}

    cell = defaultdict(lambda: [0.0, 0.0])  # (state, owner, class, area) -> miles, miles x score
    for r in fetch():
        own = OWNERS.get(r.get("ownership"))
        if not own or "f_system" not in r or int(r["stateid"]) not in name_of:
            continue
        key = (name_of[int(r["stateid"])], own, max(3, int(r["f_system"])), r["area"])
        mi = float(r["mi"])
        cell[key][0] += mi
        cell[key][1] += mi * score(MID[r["bucket"]])

    def mean(keys) -> tuple[float, float]:
        mi = sum(cell[k][0] for k in keys if k in cell)
        return (sum(cell[k][1] for k in keys if k in cell) / mi if mi else float("nan")), mi

    states = sorted({k[0] for k in cell})
    national = {}
    for a in AREAS:
        # State highways are measured in every class; their step from one class to
        # the next fills in classes other owners rarely measure. Local roads (7)
        # take the minor collector step: state-kept local roads are mostly ramps
        # and frontage roads, not like a county's back roads.
        state_by_class = {c: mean([(st, "state", c, a) for st in states])[0] for c in CLASSES}
        state_by_class[7] = state_by_class[6]
        for own in OWNERS.values():
            for c in CLASSES:
                s, mi = mean([(st, own, c, a) for st in states])
                if mi < MIN_NATIONAL_MI and c > 3:
                    s = national[f"{own}|{c - 1}|{a}"] - (state_by_class[c - 1] - state_by_class[c])
                national[f"{own}|{c}|{a}"] = round(s, 1)
    nat_state, _ = mean([(st, "state", c, a) for st in states for c in CLASSES for a in AREAS])

    out = {}
    for st in states:
        st_state, st_mi = mean([(st, "state", c, a) for c in CLASSES for a in AREAS])
        offset = (st_state - nat_state) if st_mi >= 500 else 0.0
        table = {}
        for own in ("state", "county", "city"):
            for c in CLASSES:
                for a in AREAS:
                    k = f"{own}|{c}|{a}"
                    base = national[k] + FOLLOW[own] * offset
                    s, mi = mean([(st, own, c, a)])
                    prior = base if not mi else (mi * s + WEIGHT_MI * base) / (mi + WEIGHT_MI)
                    table[k] = round(float(np.clip(prior, 0, 100)), 1)
        out[st] = {"state_roads_vs_nation": round(offset, 1), "measured_state_mi": round(st_mi), "priors": table}

    dest = REPO / "pipeline" / "tables" / "pavement_priors.json"
    dest.parent.mkdir(exist_ok=True)
    dest.write_text(json.dumps({
        "about": "Expected Pavement score for unmeasured roads, from FHWA HPMS 2024 roughness (public domain). Made by scripts/pavement_priors.py.",
        "iri_curve": [xs, ys], "national": national, "states": out,
    }, indent=1) + "\n", encoding="utf-8")
    la = out.get("Louisiana", {}).get("priors", {})
    print(f"{len(out)} states. Louisiana: state rural minor collector {la.get('state|5|rural')}, parish rural local {la.get('county|7|rural')}, "
          f"parish rural minor collector {la.get('county|5|rural')}")


if __name__ == "__main__":
    main()
