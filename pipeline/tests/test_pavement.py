"""Pavement score, version 2 (13.26): measured roads score from measurements, the rest from priors."""

from pipeline.config import load_scoring
from pipeline.pavement import measured_score, prior_score, priors, road_class
from pipeline.pavement import pavement_score as _pavement_score

PC = load_scoring()["pavement"]
MIN = load_scoring()["categories"]["min_pavement"]


def score(**kw):
    base = dict(state="Texas", owner=None, state_ref=False, hp_unpaved=False, iri=None, cracking=None, rutting=None,
                f_system=None, highway="tertiary", rural=True, tagged_paved=False, p_unpaved=None, photo_used=False, verdict=None)
    base.update(kw)
    return _pavement_score(PC, **base)


def test_measured_roads_follow_fhwa_lines():
    assert measured_score(60, None, None, PC) == 100
    assert measured_score(95, None, None, PC) == 85
    assert measured_score(170, None, None, PC) == 45
    assert measured_score(None, 5, None, PC) == 85
    assert measured_score(None, None, None, PC) is None


def test_the_worse_measurement_counts():
    # Smooth to drive on but badly cracked.
    assert measured_score(70, 30, None, PC) < MIN
    assert measured_score(70, 2, 0.1, PC) > 80


def test_rough_state_highway_is_no_longer_85():
    s, why, measured = score(owner=1, iri=200)
    assert s < MIN and measured and why == "state highway, measured rough"
    s, why, _ = score(owner=1, iri=70, cracking=1)
    assert s >= 85 and why == "state highway, measured smooth"


def test_unmeasured_roads_get_their_states_prior():
    s, why, measured = score(state="Louisiana", owner=2, f_system=6)
    assert not measured and why == "parish road, not measured"
    assert s == prior_score("Louisiana", "county", 6, True)
    # Louisiana's parish roads are expected rougher than Arkansas's county roads (its state highways are).
    assert prior_score("Louisiana", "county", 6, True) < prior_score("Arkansas", "county", 6, True)
    # Louisiana's state highways measure rougher than the nation's.
    assert priors()["states"]["Louisiana"]["state_roads_vs_nation"] < 0


def test_class_comes_from_osm_when_federal_data_has_none():
    assert road_class(None, "secondary") == 4
    assert road_class(None, "unclassified") == 6
    assert road_class(2, "secondary") == 3
    assert road_class(7, "secondary") == 7


def test_photos_and_tags_still_count():
    base = score(state="Louisiana", owner=2)[0]
    assert score(state="Louisiana", owner=2, tagged_paved=True)[0] == min(100, base + PC["tagged_paved_bonus"])
    assert score(state="Louisiana", owner=2, photo_used=True, p_unpaved=0.6)[0] < base


def test_federal_unpaved_is_zero():
    assert score(owner=2, hp_unpaved=True)[0] == 0


def test_people_win():
    assert score(owner=2, verdict="good")[0] >= MIN
    assert score(owner=1, iri=60, verdict="rough")[0] < MIN
    assert score(owner=1, verdict="gravel")[0] == 0
