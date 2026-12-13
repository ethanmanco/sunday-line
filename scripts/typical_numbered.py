"""Typical posted limits on numbered routes, for the on-request scorer.

    .venv/Scripts/python.exe scripts/typical_numbered.py [--out-dir E:/sunday-line-data/out]

A state build works out what the state's numbered routes are mostly posted at in
OpenStreetMap and guesses the rest from that. A road scored on request has no
such numbers, so it fell back to the state's legal default: 70 mph on a Texas farm
road where the build said 55. Each build saves its numbers next to its export
(typical_numbered.json); this gathers them into pipeline/tables/typical_numbered.json.

Run it after a national rebuild and commit the table. A state with no saved
numbers keeps what the table has. Only states with their own speed rules (Texas,
Louisiana and Arkansas today) use them, so only those have any.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))
from pipeline.build import TYPICAL_NUMBERED  # noqa: E402
from pipeline.config import STATE_CODES  # noqa: E402
from pipeline.files import write_text  # noqa: E402

ABOUT = ("Most common posted limit (mph) on numbered routes by state and road class, from OpenStreetMap, as each state's "
         "build worked it out. Made by scripts/typical_numbered.py; used by the on-request scorer.")


def gather(out: Path, table: Path = TYPICAL_NUMBERED) -> dict:
    states = json.loads(table.read_text(encoding="utf-8"))["states"] if table.exists() else {}
    for state, code in STATE_CODES.items():
        # Only the state's own build: a neighbor's sees a strip of it along the border.
        f = out / code.lower() / "typical_numbered.json"
        found = json.loads(f.read_text(encoding="utf-8")).get(state) if f.exists() else None
        if found:
            states[state] = found
    return {"about": ABOUT, "states": dict(sorted(states.items()))}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-dir", type=Path, default=Path("E:/sunday-line-data/out"))
    args = ap.parse_args()
    got = gather(args.out_dir)
    write_text(TYPICAL_NUMBERED, json.dumps(got, indent=1) + "\n")
    print(f"{len(got['states'])} states: {', '.join(got['states'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
