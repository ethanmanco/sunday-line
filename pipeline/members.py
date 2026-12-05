"""Members' reports in the build (plan 13.29): posted limits and pavement.

    python -m pipeline.members fetch [--repo <checkout linked to the Supabase project>]

Reads the app's public per-road summary (the road_community view) with a
read-only query (`npx supabase db query --remote --read-only`, run from the
repo, so it needs the linked project and no key in the code) and saves counts
only, never who reported, to DATA_DIR/raw/members/road_community.json. Run it
before a rebuild; without the file the build uses no member reports.

What the build does with them:

- Posted limit: once 2 or more members report the same limit (the app shows a
  reported limit from 2 too; ties go to the lower one). It sets the limit on
  every stretch of the road that has no OpenStreetMap limit, ahead of federal
  data, the sign survey and estimates: members see today's signs. A stretch
  with its own OpenStreetMap limit keeps it, since a member reports one number
  for the whole road.
- Pavement: once 3 members rate it (as many as a flag needs) and two thirds of
  them agree. Smooth, patchy, rough or loose gravel replace the measured or
  expected score. Ethan's review verdicts still come first.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import time
from pathlib import Path

from .config import DATA_DIR

MIN_SPEED_REPORTS = 2
MIN_PAVEMENT_RATINGS = 3
AGREE = 2 / 3
KINDS = ("smooth", "patchy", "rough", "loose_gravel")
ROAD_ID = re.compile(r"^[a-f0-9]{12}$")
REPO = Path(__file__).resolve().parents[1]

QUERY = """select road_id, reported_limit, reported_limit_count,
       pavement_smooth, pavement_patchy, pavement_rough, pavement_loose_gravel
from public.road_community
where reported_limit is not null
   or pavement_smooth + pavement_patchy + pavement_rough + pavement_loose_gravel > 0;"""


def path() -> Path:
    return DATA_DIR / "raw" / "members" / "road_community.json"


def _int(v) -> int:
    return v if isinstance(v, int) and not isinstance(v, bool) and v >= 0 else 0


def clean(rows: list) -> dict[str, dict]:
    """Rows from the database (untrusted) -> {road_id: {"limit", "limit_reports", "pavement": {kind: n}}}."""
    out = {}
    for r in rows:
        if not isinstance(r, dict) or not isinstance(r.get("road_id"), str) or not ROAD_ID.match(r["road_id"]):
            continue
        lim = r.get("reported_limit")
        out[r["road_id"]] = {
            "limit": lim if isinstance(lim, int) and not isinstance(lim, bool) and 5 <= lim <= 85 and lim % 5 == 0 else None,
            "limit_reports": _int(r.get("reported_limit_count")),
            "pavement": {k: _int(r.get(f"pavement_{k}")) for k in KINDS},
        }
    return out


def load() -> dict[str, dict]:
    p = path()
    if not p.exists():
        return {}
    return json.loads(p.read_text(encoding="utf-8")).get("roads", {})


def reported_limit(m: dict | None) -> int | None:
    """The limit members agree on, or None."""
    if not m or m.get("limit") is None or m.get("limit_reports", 0) < MIN_SPEED_REPORTS:
        return None
    return int(m["limit"])


def pavement_verdict(m: dict | None) -> tuple[str, int] | None:
    """(kind, ratings) when enough members rate the pavement and two thirds agree."""
    if not m:
        return None
    counts = m.get("pavement") or {}
    total = sum(counts.get(k, 0) for k in KINDS)
    if total < MIN_PAVEMENT_RATINGS:
        return None
    kind = max(KINDS, key=lambda k: counts.get(k, 0))
    return (kind, total) if counts.get(kind, 0) >= AGREE * total else None


def fetch(repo: Path = REPO) -> None:
    """Save the summary from the live database (read-only)."""
    sql = path().parent / "road_community.sql"
    sql.parent.mkdir(parents=True, exist_ok=True)
    sql.write_text(QUERY, encoding="utf-8")
    res = subprocess.run(["npx", "supabase", "db", "query", "--remote", "--read-only", "--file", str(sql)],
                         cwd=repo, capture_output=True, text=True, encoding="utf-8", shell=True)
    if res.returncode:
        raise SystemExit(f"The read-only query failed (is {repo} linked to the Supabase project?)\n"
                         + res.stderr[-2000:])
    rows = json.loads(res.stdout[res.stdout.index("{"):])["rows"]
    roads = clean(rows)
    path().write_text(json.dumps({"fetched": time.strftime("%Y-%m-%d %H:%M"), "roads": roads}, indent=0), encoding="utf-8")
    limits = sum(1 for m in roads.values() if reported_limit(m) is not None)
    pave = sum(1 for m in roads.values() if pavement_verdict(m) is not None)
    print(f"{len(roads)} roads with member reports; {limits} with an agreed limit, {pave} with agreed pavement. Saved to {path()}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["fetch"])
    ap.add_argument("--repo", type=Path, default=REPO, help="a checkout linked to the Supabase project")
    fetch(ap.parse_args().repo)
