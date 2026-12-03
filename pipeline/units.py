"""Unit conversions shared across the pipeline.

Only copies with exactly these values use them. A few places keep their own
(different) numbers on purpose, so outputs stay the same: build.py's
111.32 / 111.3 km per degree, and reference.py's 1609 m per mile.
"""
from __future__ import annotations

M_PER_DEG_LAT = 111_320.0   # meters per degree of latitude (and of longitude at the equator)
M_PER_MILE = 1609.344
KM_PER_MILE = 1.609344
FT_PER_M = 3.28084
