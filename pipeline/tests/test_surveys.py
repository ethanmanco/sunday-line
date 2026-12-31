"""State pavement surveys (plan 165): they fill in roads federal data didn't measure."""

import gzip
import json

import numpy as np
import pytest
from pyproj import Transformer

from pipeline import surveys
from pipeline.config import load_scoring
from pipeline.pavement import pavement_score
from pipeline.surveys import SURVEYS, SurveyIndex, describe, number, paved_since, to_score, year_of

CFG = load_scoring()
PC, MIN = CFG["pavement"], CFG["categories"]["min_pavement"]
FWD = Transformer.from_crs(4326, 26917, always_xy=True)
LON, LAT = -82.5, 35.5


def road(n=31, dlat=0.0):
    x, y = FWD.transform(np.linspace(LON, LON + 0.03, n), np.full(n, LAT + dlat))
    pxy = np.column_stack([x, y])
    return pxy, np.hypot(*np.diff(pxy, axis=0).T)


def index(tmp_path, monkeypatch, pieces, state="North Carolina"):
    monkeypatch.setattr(surveys, "path", lambda st: tmp_path / "s.json.gz")
    (tmp_path / "s.json.gz").write_bytes(gzip.compress(json.dumps(pieces).encode()))
    return SurveyIndex([state], [state], FWD, PC["iri_curve"])


def test_a_states_own_poor_line_is_our_rough_line():
    poor = {"North Carolina": 60, "Ohio": 55, "South Carolina": 2.2, "Virginia": 60}
    for st, line in poor.items():
        assert to_score(SURVEYS[st], line, PC["iri_curve"]) == MIN
        assert to_score(SURVEYS[st], line * 0.95, PC["iri_curve"]) < MIN
    w = SURVEYS["Washington"]
    assert to_score(w, number(w, "Fair"), None) >= MIN > to_score(w, number(w, "Poor"), None)
    m = SURVEYS["Missouri"]
    assert to_score(m, number(m, "GOOD"), None) >= 80 and to_score(m, number(m, "NOT GOOD"), None) < MIN
    # Roughness goes on the federal curve: Mount Sterling Road's 184 is rough.
    assert to_score(SURVEYS["Tennessee"], 184, PC["iri_curve"]) < MIN


def test_wording_follows_the_state():
    nc = SURVEYS["North Carolina"]
    assert describe(nc, 92, to_score(nc, 92, None), 2026) == "rated good by the state in 2026"
    assert describe(nc, 50, to_score(nc, 50, None), 2025) == "rated poor by the state in 2025"
    assert describe(SURVEYS["South Carolina"], 2.44, 63, 2022) == "scored 2.4 out of 5 by the state in 2022"
    assert describe(SURVEYS["Tennessee"], 184, 39, 2023) == "measured rough by the state in 2023"
    assert describe(SURVEYS["Missouri"], 1, 85, None) == "rated good by the state"


def test_unrated_pieces_and_years():
    assert number(SURVEYS["Virginia"], -1) is None and number(SURVEYS["Tennessee"], 0) is None
    assert number(SURVEYS["Washington"], "NS/NR/UC") is None and number(SURVEYS["Ohio"], None) is None
    assert year_of(SURVEYS["Kentucky"], {"EVAL_DATE": 1719273600000}) == 2024
    assert year_of(SURVEYS["North Carolina"], {"PCS_SRVY_YR": 2026}) == 2026
    assert year_of(SURVEYS["South Carolina"], {}) == 2022 and year_of(SURVEYS["Missouri"], {}) is None


def test_a_rating_needs_most_of_the_road(tmp_path, monkeypatch):
    pxy, L = road()
    whole = [[90, 2026, [[LON - 0.001, LAT + 0.00005], [LON + 0.031, LAT + 0.00005]]]]
    score, why = index(tmp_path, monkeypatch, whole).for_road(pxy, L, 0.5)
    assert score == pytest.approx(90) and why == "rated good by the state in 2026"
    short = [[90, 2026, [[LON, LAT], [LON + 0.01, LAT]]]]
    assert index(tmp_path, monkeypatch, short).for_road(pxy, L, 0.5) is None


def test_a_side_road_is_not_matched(tmp_path, monkeypatch):
    pxy, L = road()
    across = [[20, 2026, [[LON + 0.001 * k, LAT - 0.01], [LON + 0.001 * k, LAT + 0.01]]] for k in range(31)]
    assert index(tmp_path, monkeypatch, across).for_road(pxy, L, 0.1) is None
    # A parallel road past the matching distance isn't either.
    assert index(tmp_path, monkeypatch, [[20, 2026, [[LON, LAT + 0.0004], [LON + 0.03, LAT + 0.0004]]]]).for_road(pxy, L, 0.1) is None


def test_two_ratings_average_by_length(tmp_path, monkeypatch):
    pxy, L = road()
    got = index(tmp_path, monkeypatch, [[100, 2025, [[LON, LAT], [LON + 0.02, LAT]]], [60, 2026, [[LON + 0.02, LAT], [LON + 0.03, LAT]]]])
    score, why = got.for_road(pxy, L, 0.5)
    assert score == pytest.approx(85, abs=0.5) and why.endswith("in 2025")


def test_a_survey_turned_on_but_missing_stops_the_build(tmp_path, monkeypatch):
    monkeypatch.setattr(surveys, "path", lambda st: tmp_path / "none.gz")
    assert not SurveyIndex(["Ohio"], [], FWD, None)  # off: nothing
    with pytest.raises(FileNotFoundError):
        SurveyIndex(["Ohio"], ["Ohio"], FWD, None)


def test_federal_measurements_and_people_come_first():
    def score(**kw):
        base = dict(state="North Carolina", owner=1, state_ref=False, hp_unpaved=False, iri=None, cracking=None, rutting=None,
                    f_system=None, highway="tertiary", rural=True, tagged_paved=False, p_unpaved=None, photo_used=False, verdict=None,
                    survey=(40.0, "rated poor by the state in 2026"))
        return pavement_score(PC, **{**base, **kw})

    assert score() == (40.0, "state highway, rated poor by the state in 2026", True)
    assert score(iri=70)[1] == "state highway, measured smooth"
    assert score(verdict="good")[0] == PC["verified_good"]
    assert score(members=("smooth", 4))[1] == "rated smooth by 4 members"
    assert score(check="paved")[0] == 40.0  # paved settles only what nothing measured
    assert score(survey=None)[2] is False


def test_south_carolina_leaves_out_what_it_paved_since():
    jobs = {"01020017800": [(0.0, 2.0)]}
    piece = {"routelrs": "01020017800E", "bmp": 0.0, "emp": 3.0}
    assert paved_since(piece, jobs) and not paved_since({**piece, "bmp": 1.5}, jobs)
    assert not paved_since({**piece, "routelrs": "01020017900E"}, jobs)


def test_every_survey_turned_on_is_known():
    assert "Virginia" in surveys.enabled()  # VDOT said yes, 2026-12-29
    assert set(surveys.enabled()) <= set(SURVEYS)
