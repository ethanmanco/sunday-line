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

Before and after the states it builds a small state twice and compares the two
(--repeat, Delaware by default): the same data has to give the same roads, and
this PC's memory failed a test in December 2026. Before tiles it checks every
export (python -m pipeline check) and saves their SHA-256 in
exports.sha256.json. It also won't start on members' reports older than a week.

It stops at the first thing that fails (11.82): a state that didn't export,
the Scenic pass, a missing state, a check, or tiles. It also stops after tiles
when a road got a new ID and what people or the photos said about it isn't on the
new one yet: a build only knows the last merge's new IDs, so this merge's first
show up now. Running it again builds just the states it names and merges again. Exits 1 then, and the log says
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
from run_states import ORDER, stale_because  # noqa: E402  (it puts the repo on the path)
from pipeline.check import line_for, not_in_release  # noqa: E402
from pipeline.inputs import members_age_days  # noqa: E402

# The states whose build grows memory the most (5 GB or more in the 2026-12-05 run).
BIG = ("ca", "fl", "tx")
DEFAULT_MIN = 10.0
MEMBERS_DAYS = 7  # a rebuild can take days with restarts, so not less


def last_minutes(data: Path) -> dict[str, float]:
    """Each state's minutes in its latest finished build (run_states.log), 0 for a
    state whose export is current (it will be skipped)."""
    mins: dict[str, float] = {}
    logfile = data / "run_states.log"
    if logfile.exists():
        for m in re.finditer(r" ([a-z]{2}): finished in ([\d.]+) min", logfile.read_text(encoding="utf-8")):
            mins[m.group(1)] = float(m.group(2))
    for st in ORDER:
        export = data / "out" / st / "export.json"
        if export.exists() and stale_because(export, st) is None:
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


def members_problem(now: float) -> str | None:
    """Why the saved members' reports and accepted checks shouldn't be built from, or None."""
    age = members_age_days(now)
    if age is not None and age <= MEMBERS_DAYS:
        return None
    return (("No members' reports or accepted checks are saved" if age is None else f"The saved members' reports are {age:.0f} days old")
            + ", so roads people reported or checked since would be built as if nobody had. Run `python -m pipeline.members fetch`, "
            "or add --old-members to go on without.")


def left_behind(data: Path) -> str | None:
    """Why this merge isn't ready to publish, or None: the notes that should have
    followed a road to its new ID, and the states to build again for them."""
    rows, states = not_in_release(data / "raw" / "naip" / "gravel_scores.json", data / "out")
    if not rows:
        return None
    return (f"NOT READY TO PUBLISH: {len(rows)} notes haven't reached their road's new ID. Run this again: it builds "
            + (f"{', '.join(states)} again" if states else "no state again (only photo notes are missing)")
            + ", puts the photo notes on and merges again. Nothing was published.\n  " + "\n  ".join(line_for(r) for r in rows))


def log(msg: str, f: Path) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    print(line, flush=True)
    with f.open("a", encoding="utf-8") as out:
        out.write(line + "\n")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--lanes", type=int, default=1, choices=(1, 2, 3),
                    help="states building side by side (default 1; 3 crashed the PC once)")
    ap.add_argument("--repeat", default="de", help="small states to build twice and compare, before and after ('' for none)")
    ap.add_argument("--old-members", action="store_true", help="build from whatever members' reports are saved")
    args = ap.parse_args()
    if not os.environ.get("SUNDAY_LINE_DATA"):
        print("Set SUNDAY_LINE_DATA to the data folder first (for example E:/sunday-line-data).", file=sys.stderr)
        return 2
    data = Path(os.environ["SUNDAY_LINE_DATA"])
    logf = data / "rebuild_national.log"
    if not args.old_members and (problem := members_problem(time.time())):
        log(f"NOT STARTED: {problem}", logf)
        return 2
    env = dict(os.environ, SUNDAY_LINE_KEEP_TILES="1")
    py = sys.executable
    subprocess.Popen([py, str(REPO / "scripts" / "keep_awake.py"), str(os.getpid())])

    def same_twice(when: str) -> bool:
        for st in [s for s in args.repeat.split(",") if s]:
            code = subprocess.call([py, "-m", "pipeline", "repeat", "--region", st, "--cleanup"], cwd=REPO, env=env)
            log(f"{when}: {st} built twice: {'the same both times' if code == 0 else f'FAILED (exit {code})'}", logf)
            if code:
                log("FAILED: two builds from the same data differ, or one didn't finish. Test the PC's memory before "
                    "going on. Nothing was published.", logf)
                return False
        return True

    if not same_twice("before"):
        return 1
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

    if not same_twice("after"):
        return 1

    # Scenic v2 over the new exports (states already at the current version are skipped).
    code = subprocess.call([py, "-m", "pipeline.scenic", "apply"], cwd=REPO, env=env)
    log(f"scenic: exit {code}", logf)
    if code:
        log("FAILED at the Scenic pass. Nothing was published.", logf)
        return 1

    # The gravel notes from aerial photos (12.7): a fresh export doesn't have them.
    # First the photos of roads nobody read yet (short ones are new, plan 76), then
    # every reading again with today's facts about the road. A photo service that's
    # down only means fewer roads read: the ones read before still count.
    scores = data / "raw" / "naip" / "gravel_scores.json"
    store = data / "raw" / "naip" / "profiles.jsonl"
    if store.exists():
        code = subprocess.call([py, "-m", "pipeline.photos", "fetch", "--out", str(data / "out"), "--store", str(store)], cwd=REPO, env=env)
        log(f"gravel photos: exit {code}" + (" (not all read; going on with what there is)" if code else ""), logf)
        code = subprocess.call([py, "-m", "pipeline.photos", "score", "--out", str(data / "out"), "--store", str(store),
                                "--scores", str(scores)], cwd=REPO, env=env)
        log(f"gravel scores: exit {code}", logf)
        if code:
            log("FAILED at the gravel scores. Nothing was published.", logf)
            return 1
    if scores.exists():
        code = subprocess.call([py, "-m", "pipeline.photos", "apply", "--out", str(data / "out"), "--scores", str(scores)],
                               cwd=REPO, env=env)
        log(f"gravel notes: exit {code}", logf)
        if code:
            log("FAILED at the gravel notes. Nothing was published.", logf)
            return 1
    else:
        log(f"gravel notes: no {scores}, skipped (roads won't show the aerial-photo note)", logf)

    code = subprocess.call([py, "-m", "pipeline", "check", "--only", ",".join(ORDER), "--out", str(data / "out"),
                            "--write-manifest", str(data / "exports.sha256.json")], cwd=REPO, env=env)
    log(f"check: exit {code}", logf)
    if code:
        log("FAILED at the check of the exports. Nothing was published.", logf)
        return 1

    code = subprocess.call([py, "-m", "pipeline", "tiles"], cwd=REPO, env=env)
    log(f"tiles: exit {code}", logf)
    if code:
        log("FAILED at tiles. Nothing was published.", logf)
        return 1
    if waiting := left_behind(data):
        log(waiting, logf)
        return 1
    log("all done. Next: python scripts/publish_cells.py, then commit public/data/us, pipeline/tables/moved_cover.json "
        "and pipeline/tables/release_people.json. `python -m pipeline check --moved` lists verdicts to look at again.", logf)
    return 0


if __name__ == "__main__":
    sys.exit(main())
