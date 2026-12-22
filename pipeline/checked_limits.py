"""Posted limits checked by a person who drives the road (plan 73), in checked_limits.toml."""
from __future__ import annotations

import functools
import tomllib
from pathlib import Path


@functools.lru_cache(maxsize=1)
def entries() -> tuple[dict, ...]:
    with Path(__file__).with_name("checked_limits.toml").open("rb") as f:
        return tuple(tomllib.load(f).get("road", []))


def raised(limit: float, name: str | None, lon: float, lat: float, rows: tuple[dict, ...] | None = None) -> float:
    """A posted limit in mph, raised to the checked minimum where there is one."""
    if name:
        for r in entries() if rows is None else rows:
            w, s, e, n = r["box"]
            if r["name"] == name and w <= lon <= e and s <= lat <= n:
                limit = max(limit, float(r["at_least"]))
    return limit
