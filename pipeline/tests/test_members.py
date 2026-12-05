"""Members' reports (13.29): agreed limits and pavement ratings feed the build."""

import json

from pipeline import members
from pipeline.config import load_scoring
from pipeline.members import clean, pavement_verdict, reported_limit
from pipeline.pavement import pavement_score

PC = load_scoring()["pavement"]
MIN = load_scoring()["categories"]["min_pavement"]


def row(**kw):
    base = dict(road_id="0761139db29b", reported_limit=None, reported_limit_count=0,
                pavement_smooth=0, pavement_patchy=0, pavement_rough=0, pavement_loose_gravel=0)
    base.update(kw)
    return base


def test_bad_rows_are_dropped_and_odd_values_ignored():
    got = clean([row(), row(road_id="not-an-id"), "junk", row(road_id="aaaaaaaaaaaa", reported_limit=47, pavement_rough=-3)])
    assert set(got) == {"0761139db29b", "aaaaaaaaaaaa"}
    assert got["aaaaaaaaaaaa"]["limit"] is None and got["aaaaaaaaaaaa"]["pavement"]["rough"] == 0


def test_a_limit_needs_two_members():
    assert reported_limit(clean([row(reported_limit=45, reported_limit_count=1)])["0761139db29b"]) is None
    assert reported_limit(clean([row(reported_limit=45, reported_limit_count=2)])["0761139db29b"]) == 45
    assert reported_limit(None) is None


def test_pavement_needs_three_ratings_and_two_thirds():
    m = lambda **kw: clean([row(**kw)])["0761139db29b"]  # noqa: E731
    assert pavement_verdict(m(pavement_rough=2)) is None
    assert pavement_verdict(m(pavement_rough=2, pavement_smooth=1)) == ("rough", 3)
    assert pavement_verdict(m(pavement_rough=2, pavement_smooth=2)) is None
    assert pavement_verdict(m(pavement_smooth=3)) == ("smooth", 3)


def score(**kw):
    base = dict(state="Louisiana", owner=1, state_ref=True, hp_unpaved=False, iri=70, cracking=1, rutting=None,
                f_system=4, highway="secondary", rural=True, tagged_paved=False, p_unpaved=None,
                photo_used=False, verdict=None)
    base.update(kw)
    return pavement_score(PC, **base)


def test_members_beat_measurements_but_not_a_persons_check():
    s, why, measured = score(members=("rough", 4))
    assert s < MIN and measured and why == "rated rough by 4 members"
    assert score(members=("patchy", 3))[0] >= MIN
    assert score(members=("loose_gravel", 3))[0] == 0
    assert score(iri=250, members=("smooth", 3))[0] >= 80
    assert score(verdict="good", members=("rough", 5))[0] == PC["verified_good"]


def test_no_file_no_reports(tmp_path, monkeypatch):
    monkeypatch.setattr(members, "path", lambda: tmp_path / "none.json")
    assert members.load() == {}
    (tmp_path / "rc.json").write_text(json.dumps({"roads": clean([row(reported_limit=35, reported_limit_count=3)])}))
    monkeypatch.setattr(members, "path", lambda: tmp_path / "rc.json")
    assert reported_limit(members.load()["0761139db29b"]) == 35


def test_accepted_checks_are_cleaned_and_settle_pavement():
    from pipeline.members import clean_checks, pavement_check

    rows = [{"road_id": "abcdef012345", "kind": "paved"}, {"road_id": "abcdef012345", "kind": "rough"},
            {"road_id": "not-an-id", "kind": "paved"}, {"road_id": "0123456789ab", "kind": "drop table"}]
    assert clean_checks(rows) == {"abcdef012345": ["paved", "rough"]}
    assert pavement_check(["paved", "rough"]) == "rough" and pavement_check(["private"]) is None


def test_a_checked_road_scores_its_pavement_like_the_app():
    from pipeline.config import load_scoring
    from pipeline.pavement import pavement_score

    pc = load_scoring()["pavement"]
    base = dict(state="Louisiana", owner=2, state_ref=None, hp_unpaved=False, iri=None, cracking=None, rutting=None,
                f_system=None, highway="tertiary", rural=False, tagged_paved=False, p_unpaved=None, photo_used=False,
                verdict=None)
    assert pavement_score(pc, **base, check="paved")[::2] == (70, True)        # unmeasured: the check settles it
    assert pavement_score(pc, **base, check="rough")[::2] == (15, True)
    measured = pavement_score(pc, **{**base, "iri": 60}, check="paved")
    assert measured[0] != 70 and "measured" in measured[1]  # a measured road keeps its measurement
    assert pavement_score(pc, **{**base, "verdict": "good"}, check="rough")[0] == pc["verified_good"]  # Ethan first
