from pipeline.cameras import directions


def test_plain_and_compass_directions():
    assert directions("25") == [25]
    assert directions("NE") == [45]
    assert directions("nw") == [315]
    assert directions("359.6") == [0]


def test_lists_ranges_and_repeats():
    assert directions("40;100;160") == [40, 100, 160]
    assert directions("0;0;0") == [0]
    assert directions("228-273") == [250]
    # A range across north takes the short way round.
    assert directions("337-22") == [0]


def test_missing_or_odd_values_give_no_direction():
    assert directions(None) == []
    assert directions("") == []
    assert directions("forward") == []
    assert directions("90;up") == [90]
