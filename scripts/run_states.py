"""Run every state, one at a time, then merge them into public/data/us.

    set SUNDAY_LINE_DATA=E:\\sunday-line-data
    python scripts/run_states.py [--only de,ri] [--no-tiles] [--stop-on-failure]

Smallest states first so problems show up early; Texas and California last.
A state with an export already is skipped, so the run can be restarted,
unless the export is older than the build code or the region files: then it
was made by old rules and is built again.
One state failing doesn't stop the rest unless --stop-on-failure is given;
failures are listed at the end. Keeps Windows awake while it runs.
Alaska is left out (it needs its own plan, docs/plan.md 11.22).
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
ORDER = (
    "dc ri de ct nj nh vt ma md hi wv sc in me ky tn va oh pa ms al la ia nc ny il wi ar "
    "mi ga fl ok wa nd sd ne ks mo mn ut id or wy nv co az nm mt ca tx"
).split()


# Steps after the export (and the scoring service): changing them doesn't make an export stale.
AFTER_EXPORT = {"photos.py", "scenic.py", "scenic_refs.toml", "tiles.py", "moves.py", "borders.py",
                "score_line.py", "score_queue.py", "validate_speeds.py", "review.py"}


def build_inputs() -> list[Path]:
    """The code and settings an export is made from."""
    files = [p for p in (REPO / "pipeline").glob("*") if p.suffix in (".py", ".toml") and p.name not in AFTER_EXPORT]
    return files + list((REPO / "regions").rglob("*.toml"))


def stale_because(export: Path, inputs: list[Path]) -> Path | None:
    """The newest input changed after the export was written, or None if it's current."""
    newest = max(inputs, key=lambda p: p.stat().st_mtime, default=None)
    if newest is not None and newest.stat().st_mtime > export.stat().st_mtime:
        return newest
    return None


def log(msg: str, logfile: Path) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    print(line, flush=True)
    with logfile.open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", help="comma-separated postal codes")
    ap.add_argument("--no-tiles", action="store_true")
    ap.add_argument("--stop-on-failure", action="store_true")
    args = ap.parse_args()
    data = Path(os.environ.get("SUNDAY_LINE_DATA") or REPO / "data")
    logfile = data / "run_states.log"
    data.mkdir(parents=True, exist_ok=True)
    states = args.only.split(",") if args.only else ORDER
    failed: list[str] = []
    subprocess.Popen([sys.executable, str(REPO / "scripts" / "keep_awake.py"), str(os.getpid())])
    inputs = build_inputs()
    for st in states:
        export = data / "out" / st / "export.json"
        if export.exists():
            newer = stale_because(export, inputs)
            if newer is None:
                log(f"{st}: done already, skipped", logfile)
                continue
            log(f"{st}: export is older than {newer.relative_to(REPO)}, building again", logfile)
        log(f"{st}: starting", logfile)
        t0 = time.time()
        with (data / f"run_{st}.log").open("w", encoding="utf-8") as out:
            code = subprocess.call(
                [sys.executable, "-m", "pipeline", "state", "--region", st, "--cleanup"],
                cwd=REPO, stdout=out, stderr=subprocess.STDOUT,
            )
        mins = (time.time() - t0) / 60
        if code == 0:
            run = data / "out" / st / "run.json"
            extra = ""
            if run.exists():
                info = json.loads(run.read_text(encoding="utf-8"))
                extra = (f" ({info.get('exported_roads')} roads, {info.get('drivers_roads')} driver's roads,"
                         f" peak +{info.get('peak_growth_bytes', 0) / 1e9:.1f} GB)")
            log(f"{st}: finished in {mins:.1f} min{extra}", logfile)
        else:
            failed.append(st)
            log(f"{st}: FAILED after {mins:.1f} min (exit {code}); see run_{st}.log", logfile)
            if args.stop_on_failure:
                log("stopped at the first failure", logfile)
                return 1
    if not args.no_tiles:
        log("tiles: merging", logfile)
        code = subprocess.call([sys.executable, "-m", "pipeline", "tiles"], cwd=REPO)
        log(f"tiles: exit {code}", logfile)
    log(f"all done; failed: {', '.join(failed) or 'none'}", logfile)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
