"""Rebuild every state, one at a time, then Scenic v2, the gravel notes, then tiles.

    python scripts/rebuild_national.py [--lanes 2]

One state at a time by default: three at once crashed the PC (blue screen,
2026-11-29). --lanes 2 (or 3) splits the states into lanes that build side by
side, balanced by each state's minutes in the last run (run_states.log). The
biggest states (BIG) share one lane, so their memory peaks never overlap.

Each lane runs scripts/run_states.py on its own (states already exported are
skipped, so it can be restarted, with the same or a different --lanes). Shared elevation and land cover tiles are
kept until the end (SUNDAY_LINE_KEEP_TILES=1) so two neighboring states never
delete each other's files; delete raw/dem and raw/landcover by hand afterwards.
Keeps Windows awake while it runs. Set SUNDAY_LINE_DATA first (it won't start
without it). The aerial-photo gravel notes (12.7) are put back from the saved
scores, since a rebuild starts every export fresh.

It stops at the first thing that fails (11.82): a state that didn't export,
the Scenic pass, a missing state, or tiles. Exits 1 then, and the log says
what to look at. Then publish by hand: scripts/publish_cells.py, and commit
the small files in public/data/us.
"""
from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]

sys.path.insert(0, str(REPO / "scripts"))
from run_states import ORDER, build_inputs, stale_because  # noqa: E402

# The states whose build grows memory the most (5 GB or more in the 2026-12-05 run).
BIG = ("ca", "fl", "tx")
DEFAULT_MIN = 10.0


def last_minutes(data: Path) -> dict[str, float]:
    """Each state's minutes in its latest finished build (run_states.log), 0 for a
    state whose export is current (it will be skipped)."""
    mins: dict[str, float] = {}
    logfile = data / "run_states.log"
    if logfile.exists():
        for m in re.finditer(r" ([a-z]{2}): finished in ([\d.]+) min", logfile.read_text(encoding="utf-8")):
            mins[m.group(1)] = float(m.group(2))
    inputs = build_inputs()
    for st in ORDER:
        export = data / "out" / st / "export.json"
        if export.exists() and stale_because(export, inputs) is None:
            mins[st] = 0.0
    return mins


def make_lanes(n: int, mins: dict[str, float]) -> list[list[str]]:
    """n lanes of states, the biggest together in the first, the rest added longest
    first to whichever lane has the fewest minutes. Each lane keeps ORDER's order."""
    lanes: list[list[str]] = [[] for _ in range(n)]
    total = [0.0] * n
    rest = sorted((st for st in ORDER if st not in BIG), key=lambda st: -mins.get(st, DEFAULT_MIN))
    for st in [st for st in ORDER if st in BIG] + rest:
        i = 0 if st in BIG else min(range(n), key=lambda k: total[k])
        lanes[i].append(st)
        total[i] += mins.get(st, DEFAULT_MIN)
    return [sorted(lane, key=ORDER.index) for lane in lanes if lane]


def log(msg: str, f: Path) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    print(line, flush=True)
    with f.open("a", encoding="utf-8") as out:
        out.write(line + "\n")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--lanes", type=int, default=1, choices=(1, 2, 3),
                    help="states building side by side (default 1; 3 crashed the PC once)")
    args = ap.parse_args()
    if not os.environ.get("SUNDAY_LINE_DATA"):
        print("Set SUNDAY_LINE_DATA to the data folder first (for example E:/sunday-line-data).", file=sys.stderr)
        return 2
    data = Path(os.environ["SUNDAY_LINE_DATA"])
    logf = data / "rebuild_national.log"
    env = dict(os.environ, SUNDAY_LINE_KEEP_TILES="1")
    py = sys.executable
    subprocess.Popen([py, str(REPO / "scripts" / "keep_awake.py"), str(os.getpid())])
    procs = []
    # One lane of every state (run_states.py's order, smallest first) unless --lanes.
    lanes = make_lanes(args.lanes, last_minutes(data)) if args.lanes > 1 else [None]
    for i, lane in enumerate(lanes):
        out = (data / f"rebuild_group{i + 1}.out").open("a", encoding="utf-8")
        only = ["--only", ",".join(lane)] if lane else []
        cmd = [py, str(REPO / "scripts" / "run_states.py"), "--no-tiles", "--stop-on-failure"] + only
        procs.append(subprocess.Popen(cmd, cwd=REPO, env=env, stdout=out, stderr=subprocess.STDOUT))
        log(f"lane {i + 1} started: {','.join(lane) if lane else 'every state, one at a time'}", logf)
    codes = [p.wait() for p in procs]
    for i, code in enumerate(codes):
        log(f"lane {i + 1} exited {code}", logf)

    missing = [st for st in ORDER if not (data / "out" / st / "export.json").exists()]
    if any(codes) or missing:
        log(f"FAILED: states not exported: {', '.join(missing) or 'none'} (see run_states.log and run_<state>.log). "
            "Fix and run this again; finished states are skipped. Nothing was published.", logf)
        return 1

    # Scenic v2 over the new exports (states already at the current version are skipped).
    code = subprocess.call([py, "-m", "pipeline.scenic", "apply"], cwd=REPO, env=env)
    log(f"scenic: exit {code}", logf)
    if code:
        log("FAILED at the Scenic pass. Nothing was published.", logf)
        return 1

    # The gravel notes from aerial photos (12.7): a fresh export doesn't have them.
    scores = data / "raw" / "naip" / "gravel_scores.json"
    if scores.exists():
        code = subprocess.call([py, "-m", "pipeline.photos", "apply", "--out", str(data / "out"), "--scores", str(scores)],
                               cwd=REPO, env=env)
        log(f"gravel notes: exit {code}", logf)
        if code:
            log("FAILED at the gravel notes. Nothing was published.", logf)
            return 1
    else:
        log(f"gravel notes: no {scores}, skipped (roads won't show the aerial-photo note)", logf)

    code = subprocess.call([py, "-m", "pipeline", "tiles"], cwd=REPO, env=env)
    log(f"tiles: exit {code}", logf)
    if code:
        log("FAILED at tiles. Nothing was published.", logf)
        return 1
    log("all done. Next: python scripts/publish_cells.py, then commit public/data/us.", logf)
    return 0


if __name__ == "__main__":
    sys.exit(main())
