from pipeline.checked_limits import entries, raised

NAME = "Clyde Fant Memorial Parkway"


def test_a_checked_road_is_raised_only_where_it_says():
    assert raised(25, NAME, -93.744, 32.516) == 35
    assert raised(45, NAME, -93.744, 32.516) == 45  # never lowered
    assert raised(25, "Commerce Street", -93.744, 32.516) == 25
    assert raised(25, NAME, -95.0, 32.516) == 25
    assert raised(25, None, -93.744, 32.516) == 25


def test_every_entry_is_complete():
    for r in entries():
        w, s, e, n = r["box"]
        assert w < e and s < n and 15 <= r["at_least"] <= 80 and r["checked"]
