"""Heavy traffic and constant stopping lower a road's Overall (plan 178).

Flow and Quiet are a small part of Overall, so a fast, curvy road full of cars and
lights could still score well. On the few roads where that spoils the drive, the
whole score is lowered instead. Applied when the states are merged, so changing
these numbers needs a merge, not a rebuild: keep them here, not in scoring.toml.

Flow itself isn't used: on a small mountain road a low one mostly means side roads,
which nobody has to stop for.
"""
from __future__ import annotations

from .units import KM_PER_MILE

# Vehicles a day: where the score starts to drop, and where it has dropped all the way.
TRAFFIC = (15000, 30000)
# Lights and stop signs a mile, not counting one at each end: the same.
STOPS = (0.25, 1.5)
FREE_STOPS = 2
# What's left of the score at the far end of either; a road at both keeps this times this.
LEAST = 0.6


def _left(value: float, span: tuple[float, float]) -> float:
    lo, hi = span
    return 1 - (1 - LEAST) * min(1.0, max(0.0, (value - lo) / (hi - lo)))


def share_left(*, aadt: float | None, signals: int, stops: int, miles: float) -> float:
    """How much of its Overall a road keeps: 1 for nearly every road."""
    extra = max(0, signals + stops - FREE_STOPS)
    return round(_left(aadt or 0, TRAFFIC) * _left(extra / max(miles, 0.1), STOPS), 3)


def mark_down(r: dict) -> bool:
    """Lowers an exported road's Overall. `busy` keeps the share, for scoring a stretch of it in the app."""
    r.pop("busy", None)
    at = r.get("stops") or {}
    left = share_left(aadt=(r.get("pavement") or {}).get("traffic_aadt"), signals=at.get("signals", 0),
                      stops=at.get("stops", 0), miles=r["length_m"] / 1000 / KM_PER_MILE)
    if left >= 1:
        return False
    r["busy"] = left
    r["scores"]["overall"] = int(round(r["scores"]["overall"] * left))
    return True
