"""Pavement score, version 2 (plan 13.26).

Version 1 gave every state highway 85 and every county road a guessed number
per state (Louisiana parish roads 60), moved only 10 points by roughness past
FHWA's good and poor lines. Louisiana's state highways measure among the
roughest in the country (22% poor against about 7% in its neighbors), and the
roads its DOTD rates poor were scoring about 80.

Now:
  - Measured roads (federal data has roughness or cracking on most of the road)
    score from the measurements, on curves through FHWA's good and poor lines,
    taking the worse of roughness, cracking, and rutting.
  - Roads federal data missed but a state's own survey rated (pipeline/surveys.py,
    plan 165) score from that rating.
  - Roads nobody measured get what roads like them measure in their state:
    pipeline/tables/pavement_priors.json, by owner, road class, and rural or
    urban (made by scripts/pavement_priors.py from federal data).
  - A person's check always wins; federal "unpaved" is still 0.
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

import numpy as np

from . import hpms

PRIORS_PATH = Path(__file__).parent / "tables" / "pavement_priors.json"

# FHWA rutting lines (23 CFR 490.313): good under 0.20 in, poor over 0.40 in.
RUTTING_CURVE = [[0.0, 0.2, 0.4, 0.8], [100, 85, 45, 10]]

# OpenStreetMap road classes standing in for a federal class the data doesn't give.
OSM_CLASS = {"motorway": 3, "trunk": 3, "primary": 3, "secondary": 4, "tertiary": 5,
             "unclassified": 6, "residential": 7, "living_street": 7, "service": 7}

OWNER_WORDS = {"state": "state highway", "county": "county road", "city": "city street"}


@lru_cache(maxsize=1)
def priors() -> dict:
    return json.loads(PRIORS_PATH.read_text(encoding="utf-8"))


def _curve(x: float, pts) -> float:
    return float(np.interp(x, pts[0], pts[1]))


def measured_score(iri: float | None, cracking: float | None, rutting: float | None, pc: dict) -> float | None:
    """A score from federal measurements, or None when nothing was measured."""
    parts = []
    if iri:
        parts.append(_curve(iri, pc["iri_curve"]))
    if cracking is not None:
        parts.append(_curve(cracking, pc["cracking_curve"]))
    if rutting is not None:
        parts.append(_curve(rutting, RUTTING_CURVE))
    if not parts:
        return None
    return min(parts) if pc.get("combine", "worse") == "worse" else float(np.mean(parts))


def owner_group(owner: int | None, state_ref: bool, city_street: bool, pc: dict) -> str:
    if owner in hpms.OWNER_STATE or state_ref:
        return "state"
    if owner in hpms.OWNER_CITY or (owner is None and city_street):
        return "city"
    if owner in hpms.OWNER_COUNTY:
        return "county"
    return pc.get("unknown_owner", "county")


def road_class(f_system: int | None, highway: str) -> int:
    """Federal functional class 3 (arterial) to 7 (local)."""
    if f_system:
        return int(min(7, max(3, f_system)))
    return OSM_CLASS.get(highway, 6)


def prior_score(state: str | None, group: str, fclass: int, rural: bool) -> float:
    key = f"{group}|{fclass}|{'rural' if rural else 'urban'}"
    p = priors()
    st = p["states"].get(state or "")
    if st and key in st["priors"]:
        return float(st["priors"][key])
    return float(p["national"][key])


def describe(score: float) -> str:
    return "smooth" if score >= 80 else "fair" if score >= 55 else "rough"


def pavement_score(pc: dict, *, state: str | None, owner: int | None, state_ref: bool, hp_unpaved: bool,
                   iri: float | None, cracking: float | None, rutting: float | None,
                   f_system: int | None, highway: str, rural: bool,
                   tagged_paved: bool, p_unpaved: float | None, photo_used: bool, verdict: str | None,
                   city_street: bool = False, members: tuple[str, int] | None = None,
                   check: str | None = None, survey: tuple[float, str] | None = None) -> tuple[float, str, bool]:
    """Pavement quality, 0 to 100, a plain-language reason, and whether it was measured.

    `members`: what members agree the pavement is, and how many rated it
    (pipeline/members.py); it counts as measured, after a person's check.
    `check`: an accepted road check (gravel, rough, or paved), after Ethan's own
    verdict; paved only settles pavement nothing measured (as the app does).
    `survey`: the state's own rating on our scale and how to say it, for a road
    federal data didn't measure.
    """
    if verdict == "good":
        return pc["verified_good"], "checked by a person: good pavement", True
    if verdict == "rough":
        return pc["verified_rough"], "checked by a person: rough pavement", True
    if verdict == "gravel":
        return 0.0, "checked by a person: gravel or dirt", True
    if check == "gravel":
        return 0.0, "gravel, checked by people", True
    if check == "rough":
        return pc["verified_rough"], "rough, checked by people", True
    if members:
        kind, n = members
        score = {"smooth": pc["verified_good"], "patchy": pc["members_patchy"], "rough": pc["verified_rough"],
                 "loose_gravel": 0.0}[kind]
        return float(score), f"rated {kind.replace('_', ' ')} by {n} members", True
    if hp_unpaved:
        return 0.0, "unpaved in federal road data", True
    group = owner_group(owner, state_ref, city_street, pc)
    who = "parish road" if group == "county" and state == "Louisiana" else OWNER_WORDS[group]
    measured = measured_score(iri, cracking, rutting, pc)
    if measured is not None:
        score, why = measured, f"{who}, measured {describe(measured)}"
    elif survey is not None:
        return float(np.clip(survey[0], 0, 100)), f"{who}, {survey[1]}", True
    else:
        score = prior_score(state, group, road_class(f_system, highway), rural)
        why = f"{who}, not measured"
        if tagged_paved:
            score += pc["tagged_paved_bonus"]
    if measured is None and check == "paved":
        return pc["checked_paved"], "paved, checked by people", True
    if photo_used and p_unpaved is not None:
        score -= pc["photo_penalty"] * p_unpaved
    return float(np.clip(score, 0, 100)), why, measured is not None
