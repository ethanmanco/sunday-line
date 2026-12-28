"""Lower guesses on state roads where the usual guess ran high (plan 173)."""

import re

import pytest

from pipeline.build import guess_limit
from pipeline.config import load_region

NUMBERED = {("Texas", "primary"): 75, ("Texas", "secondary"): 70, ("Texas", "tertiary"): 55, ("Texas", "*"): 70}


def guess(state, highway, slug, *, owner=1, ref="", **over):
    region = load_region(slug)
    args = dict(ownership=owner, route_ref=re.compile(r"(TX|FM|RM|US) ?\d"), kept_by_state=owner == 1, in_town=False, in_park=False,
                sd=region.speed_defaults.get(state), state=state, typical=NUMBERED, region=region)
    return guess_limit({"ref": ref}, highway, **{**args, **over})


@pytest.mark.parametrize("state,slug,highway,mph", [
    ("Texas", "tx", "primary", 55), ("Texas", "tx", "secondary", 55), ("Texas", "tx", "tertiary", 55),
    ("Connecticut", "ct", "secondary", 40), ("New Mexico", "nm", "primary", 50), ("New Mexico", "nm", "secondary", 45),
])
def test_state_roads_there_are_guessed_lower(state, slug, highway, mph):
    assert guess(state, highway, slug, ref="FM 337" if state == "Texas" else "") == (mph, "estimated", "state")


def test_a_numbered_route_with_no_known_owner_counts_as_the_states():
    assert guess("Texas", "secondary", "tx", owner=None, ref="RM 337")[0] == 55


def test_county_roads_and_other_states_keep_their_guess():
    assert guess("Vermont", "secondary", "vt")[0] == 55
    assert guess("Texas", "secondary", "tx", owner=2) == guess("Texas", "secondary", "tx", owner=2, ref="CR 5")
    assert guess("Connecticut", "secondary", "ct", owner=2)[2] == "local"


def test_it_only_ever_lowers():
    assert guess("Texas", "secondary", "tx", ref="FM 1", typical={("Texas", "secondary"): 50})[0] == 50
