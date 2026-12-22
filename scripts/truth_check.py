"""How well the scores agree with Ethan's own road ratings (plan 14.1).

    .venv/Scripts/python.exe scripts/truth_check.py [--fetch] [--exports DIR] [--before DIR]

--fetch reads the ratings from the live database with a read-only query
(`npx supabase db query --remote --read-only`, from the linked checkout, no key
in the code) and saves them to DATA_DIR/raw/truth/ratings.json. Without it the
last saved file is used. The ratings are the site admin's own; nothing here is
published.

Then it scores the exports in --exports (default DATA_DIR/out, the latest build)
against them, the same way the site would show the roads (unknown pavement left
out of Overall), and prints:

- agreement per part (Spearman rank correlation, like /admin/ratings): does the
  order of the scores match the order of the ratings?
- the roads where Overall and the rating disagree most (rating 1 to 5 read as
  0 to 100).

With --before DIR (for example DATA_DIR/before_14_9, the published exports) it
shows both, so a scoring change can be judged before it goes live.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))

from pipeline.config import load_scoring  # noqa: E402
from pipeline.rules import pavement_known, unknown_pavement, unmeasured_pavement  # noqa: E402

DATA = Path(os.environ.get("SUNDAY_LINE_DATA", "E:/sunday-line-data"))
SAVED = DATA / "raw" / "truth" / "ratings.json"
PARTS = ("overall", "twisty", "speed", "pavement", "flow")
QUERY = "select road_id, overall, twisty, speed, pavement, flow, note, updated_at from public.truth_ratings order by updated_at;\n"


def fetch() -> list[dict]:
    SAVED.parent.mkdir(parents=True, exist_ok=True)
    sql = SAVED.parent / "ratings.sql"
    sql.write_text(QUERY, encoding="utf-8")
    res = subprocess.run(["npx", "supabase", "db", "query", "--remote", "--read-only", "--file", str(sql)],
                         cwd=REPO, capture_output=True, text=True, encoding="utf-8", shell=True)
    if res.returncode:
        raise SystemExit("The read-only query failed:\n" + res.stderr[-2000:])
    rows = json.loads(res.stdout[res.stdout.index("{"):])["rows"]
    SAVED.write_text(json.dumps({"fetched": time.strftime("%Y-%m-%d %H:%M"), "ratings": rows}, indent=0), encoding="utf-8")
    return rows


def ranks(xs: list[float]) -> list[float]:
    """Ranks from 1, ties sharing their average rank (as lib/truth.ts)."""
    order = sorted(range(len(xs)), key=lambda i: xs[i])
    out = [0.0] * len(xs)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and xs[order[j + 1]] == xs[order[i]]:
            j += 1
        for k in range(i, j + 1):
            out[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return out


def spearman(a: list[float], b: list[float]) -> float | None:
    """-1 to 1, or None with under 5 pairs or no spread (as lib/truth.ts)."""
    if len(a) != len(b) or len(a) < 5:
        return None
    ra, rb = ranks(a), ranks(b)
    ma, mb = sum(ra) / len(ra), sum(rb) / len(rb)
    num = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    da = sum((x - ma) ** 2 for x in ra)
    db = sum((y - mb) ** 2 for y in rb)
    return num / (da * db) ** 0.5 if da and db else None


def words(r: float | None) -> str:
    if r is None:
        return "not enough ratings yet (5 or more)"
    w = "strong" if r >= 0.7 else "fair" if r >= 0.4 else "weak" if r >= 0.1 else "none"
    return f"{w} ({r:.2f})"


def load_roads(exports: Path, ids: set[str], cfg: dict) -> dict[str, dict]:
    """The rated roads from every state's export, as the site shows them."""
    found = {}
    for d in sorted(exports.iterdir()):
        f = d / "export.json"
        if not f.exists():
            continue
        data = json.loads(f.read_text(encoding="utf-8"))
        for r in data["roads"]:
            if r["id"] in ids:
                unknown_pavement(r, cfg)
                unmeasured_pavement(r, data.get("scoring_version"), cfg)
                found[r["id"]] = r
    return found


def score(r: dict, part: str) -> float | None:
    if part == "pavement" and not pavement_known(r):
        return None
    return r["scores"].get(part)


def report(label: str, ratings: list[dict], roads: dict[str, dict]) -> None:
    rated = [t for t in ratings if t["road_id"] in roads]
    print(f"\n== {label}: {len(rated)} of {len(ratings)} rated roads found")
    for part in PARTS:
        pairs = [(t[part], score(roads[t["road_id"]], part)) for t in rated]
        pairs = [(a, b) for a, b in pairs if a is not None and b is not None]
        print(f"   {part:9} {words(spearman([a for a, _ in pairs], [b for _, b in pairs]))}, {len(pairs)} roads")
    gap = [(abs((t["overall"] - 1) * 25 - roads[t["road_id"]]["scores"]["overall"]), t) for t in rated if t["overall"] is not None]
    if gap:
        print("   biggest Overall disagreements (you 1 to 5 as 0 to 100, score):")
        for g, t in sorted(gap, key=lambda x: -x[0])[:10]:
            r = roads[t["road_id"]]
            s = r["scores"]
            parts = ", ".join(f"{p[0].upper()}{s.get(p)}/{t[p] or '-'}" for p in ("twisty", "speed", "pavement", "flow"))
            print(f"     {r['name'][:32]} ({r.get('state')}): you {t['overall']}, score {s['overall']} [{parts}]"
                  f"{'  note: ' + t['note'] if t.get('note') else ''}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--fetch", action="store_true", help="read the ratings from the live database first (read-only)")
    ap.add_argument("--exports", type=Path, default=DATA / "out")
    ap.add_argument("--before", type=Path, help="exports to compare against, for example the published ones")
    args = ap.parse_args()
    if args.fetch:
        ratings = fetch()
    elif SAVED.exists():
        ratings = json.loads(SAVED.read_text(encoding="utf-8"))["ratings"]
    else:
        raise SystemExit("No saved ratings yet: run with --fetch.")
    print(f"{len(ratings)} ratings")
    if not ratings:
        return
    cfg = load_scoring()
    ids = {t["road_id"] for t in ratings}
    if args.before:
        report(f"before ({args.before})", ratings, load_roads(args.before, ids, cfg))
    report(f"now ({args.exports})", ratings, load_roads(args.exports, ids, cfg))


if __name__ == "__main__":
    sys.exit(main())
