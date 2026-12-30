"""What an export was built from, so a restarted run knows which to build again.

`state` saves inputs.json next to each export: a SHA-256 of every code, settings
and table file the build reads, the state's region file, the sign, limit and pavement surveys, and
what people said about its roads (review verdicts, accepted checks, members'
reports). run_states builds a state again when any of them differs.

It used to compare file times. That missed two things: scenic and photos rewrite
an export, so an export from old rules looked new again; and the tables weren't
looked at.

Exports made before 2026-12-13 have no inputs.json, so every state counts as
stale once and is built at the next national rebuild.
"""
from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path

from . import land_roads, limits, members, moves, signs, surveys
from .config import REVIEW_DIR, load_region, load_scoring, region_path
from .files import write_text

NAME = "inputs.json"
PACKAGE = Path(__file__).resolve().parent

# Steps after the export, the on-request scorer and checks: changing them doesn't change an export.
AFTER_EXPORT = {"photos.py", "scenic.py", "scenic_refs.toml", "tiles.py", "busy.py", "moves.py", "borders.py", "score_line.py",
                "score_queue.py", "validate_speeds.py", "review.py", "check.py", "inputs.py"}
# Written after the builds. The first is the on-request scorer's; the second says where old
# road IDs went, and only what it changes for a state's own roads counts (see `people`).
TABLES_AFTER_EXPORT = {"typical_numbered.json", "moved_cover.json", "release_people.json"}
# What people settled that the last merge's roads were built with, by road ID. Written by
# `tiles` from the exports' records; commit it with the release. `check --moved` compares it
# with `people` to find what a road's new ID is still missing.
RELEASE_PEOPLE = PACKAGE / "tables" / "release_people.json"


def build_inputs(package: Path = PACKAGE) -> list[Path]:
    """The code, settings and tables every export is made from."""
    files = [p for p in package.glob("*") if p.suffix in (".py", ".toml") and p.name not in AFTER_EXPORT]
    files += [p for p in (package / "tables").glob("*.json") if p.name not in TABLES_AFTER_EXPORT]
    return sorted(files)


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:16]


def _file_sha(p: Path) -> str:
    # Git may change the line endings on a fresh checkout; that isn't a change.
    return _sha(p.read_bytes().replace(b"\r\n", b"\n"))


def file_hashes(slug: str) -> dict[str, str]:
    out = {p.relative_to(PACKAGE).as_posix(): _file_sha(p) for p in build_inputs()}
    region = region_path(slug)
    out[f"regions/{region.name}"] = _file_sha(region)
    for kind in land_roads.KINDS:
        p = land_roads.path(kind)
        out[f"public land: {kind}"] = _sha(p.read_bytes()) if p.exists() else "none"
    on = load_scoring().get("speed_signs", {}).get("states", [])
    for state in load_region(slug).states:
        if state in on:
            p = signs.path(state)
            out[f"sign survey: {state}"] = _file_sha(p) if p.exists() else "none"
        if state in limits.enabled():
            p = limits.path(state)
            out[f"speed limits: {state}"] = _sha(p.read_bytes()) if p.exists() else "none"
        if state in surveys.enabled():
            p = surveys.path(state)
            out[f"pavement survey: {state}"] = _sha(p.read_bytes()) if p.exists() else "none"
    return out


def people() -> dict[str, list]:
    """Road ID -> what people settled about it, as the build reads it: [verdict,
    agreed limit, agreed pavement, accepted checks]. Not how many said so or a
    note beside it, so one more report of the same thing doesn't rebuild a state."""
    vpath = REVIEW_DIR / "verdicts.json"
    verdicts = moves.carried(json.loads(vpath.read_text(encoding="utf-8")) if vpath.exists() else {})
    reports, checks = moves.carried(members.load()), moves.carried(members.load_checks())
    out = {}
    for rid in {*verdicts, *reports, *checks}:
        pavement = members.pavement_verdict(reports.get(rid))
        said = [verdicts.get(rid, {}).get("verdict"), members.reported_limit(reports.get(rid)),
                pavement[0] if pavement else None, sorted(checks.get(rid, []))]
        if any(said):
            out[rid] = said
    return out


def release_people() -> dict[str, list]:
    return json.loads(RELEASE_PEOPLE.read_text(encoding="utf-8")) if RELEASE_PEOPLE.exists() else {}


def built_with(export: Path) -> dict:
    """An export's record ({} if it has none, or none that can be read)."""
    try:
        was = json.loads(export.with_name(NAME).read_text(encoding="utf-8"))
        return was if isinstance(was, dict) else {}
    except (OSError, ValueError):
        return {}


def current(slug: str) -> dict:
    """Read before a build starts, so a file edited while it runs makes the result stale."""
    return {"files": file_hashes(slug), "people": people()}


def save(out_dir: Path, inputs: dict, road_ids: list[str]) -> None:
    ids = set(road_ids)
    write_text(out_dir / NAME, json.dumps({
        "files": inputs["files"],
        "people": {k: v for k, v in sorted(inputs["people"].items()) if k in ids},
        "roads": sorted(ids),
    }, separators=(",", ":")))


def stale_because(export: Path, slug: str) -> str | None:
    """Why an export has to be built again, in plain words, or None if it's current."""
    stamp = export.with_name(NAME)
    if not stamp.exists():
        return ("it has no record of what it was built from. Exports made before 2026-12-13 have none, "
                "so every state is built again once; this is expected")
    try:
        was = json.loads(stamp.read_text(encoding="utf-8"))
        files, said, roads = was["files"], was["people"], set(was["roads"])
    except (ValueError, KeyError, TypeError):
        return f"its {NAME} can't be read"
    now = current(slug)
    changed = sorted(k for k in {*files, *now["files"]} if files.get(k) != now["files"].get(k))
    if changed:
        more = f" and {len(changed) - 5} more" if len(changed) > 5 else ""
        return f"changed since it was built: {', '.join(changed[:5])}{more}"
    here = {k: v for k, v in now["people"].items() if k in roads}
    if here != said:
        n = sum(1 for k in {*here, *said} if here.get(k) != said.get(k))
        return f"verdicts, checks or members' reports changed on {n} of its roads"
    return None


def members_age_days(now: float) -> float | None:
    """How old the saved members' reports are, or None if they were never fetched."""
    files = (members.path(), members.checks_path())
    try:
        got = [json.loads(p.read_text(encoding="utf-8"))["fetched"] for p in files]
        return (now - min(time.mktime(time.strptime(g, "%Y-%m-%d %H:%M")) for g in got)) / 86400
    except (OSError, ValueError, KeyError, TypeError):
        return None
