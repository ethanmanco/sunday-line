"""When a road someone added is a driver's road (plan 130)."""
from pipeline import rules
from pipeline.config import load_scoring

CFG = load_scoring()
FAST = {25: 1.0, 30: 1.0, 35: 1.0, 40: 1.0}


def why(**kw):
    base = dict(share=FAST, overall=40, paved=True, pavement=70, pavement_measured=True, miles=7.1,
                probably_gravel=False, cfg=CFG)
    return rules.not_drivers(**{**base, **kw})


def test_a_good_road_is_one():
    assert why() == []


def test_each_rule_says_why():
    assert why(miles=0.6) == ["under 1 mile long"]
    assert why(paved=False) == ["gravel or dirt"]
    assert why(probably_gravel=True) == [rules.BACK_ROAD]
    assert why(pavement=40) == ["rough pavement"]
    assert why(overall=20) == ["overall score under 30"]
    assert why(share={**FAST, 30: 0.5, 35: 0.5, 40: 0.5}) == ["speed limit under 30 mph"]


def test_unmeasured_pavement_does_not_count():
    assert why(pavement=40, pavement_measured=False) == []


def test_a_slower_road_needs_a_better_score():
    slow = {25: 1.0, 30: 1.0, 35: 0.3, 40: 0.0}
    assert why(share=slow) == ["speed limit under 35 mph and overall score under 45"]
    assert why(share=slow, overall=50) == []


def test_the_reasons_match_the_build():
    # speed_reason is the build's own rule, so both say the same thing about the same road.
    share = {**FAST, 30: 0.7}
    assert why(share=share, overall=40)[0] == rules.speed_reason(share, 40, CFG)
