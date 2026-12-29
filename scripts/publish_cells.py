"""Publish the road squares to the sunday-line-data repo (GitHub Pages).

    python scripts/publish_cells.py [--repo ../sunday-line-data] [--no-push]

The squares (public/data/us/cells, about 460 MB, and the map's smaller ones in
public/data/us/map, about 150 MB) are too big for Vercel's static files, so the
app loads them from GitHub Pages (docs/plan.md 11.31, 67), which holds 1 GB.
Run this after `python -m pipeline tiles`, then commit the small files left in
public/data/us (index.json, road-cells.json, top.json, top-gravel.json, top-bounties.json, blocks/) to this repo.

It first checks that the squares and the small files come from the same merge
(python -m pipeline check --release) and publishes nothing if they don't.

Each publish replaces the data repo's history with one commit, so the repo
stays about one copy of the data in size. Push as ethanmanco.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import shutil
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
CELLS = REPO / "public" / "data" / "us" / "cells"
sys.path.insert(0, str(REPO))
from pipeline.check import release_problems  # noqa: E402


def git(repo: Path, *args: str) -> None:
    subprocess.run(["git", "-c", "core.autocrlf=false", *args], cwd=repo, check=True)


# Files that don't come from the pipeline: the camera layer and its weekly job
# (plan 53), and the About page's film (plan 87). Each publish starts a new history, so take the newest copies from GitHub.
KEEP = ("cameras.json", "cams", ".github", "film")


def keep_from_remote(dest: Path) -> None:
    git(dest, "fetch", "-q", "origin", "main")
    for path in KEEP:
        has = subprocess.run(["git", "-C", str(dest), "cat-file", "-e", f"FETCH_HEAD:{path}"], capture_output=True)
        if has.returncode == 0:
            git(dest, "checkout", "-q", "FETCH_HEAD", "--", path)
            print(f"kept {path} from GitHub")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", type=Path, default=REPO.parent / "sunday-line-data")
    ap.add_argument("--no-push", action="store_true")
    args = ap.parse_args()
    dest: Path = args.repo
    if not (dest / ".git").exists():
        print(f"{dest} is not a checkout of ethanmanco/sunday-line-data", file=sys.stderr)
        return 1
    small = CELLS.with_name("map")
    files, map_files = sorted(CELLS.glob("*.json")), sorted(small.glob("*.json"))
    if not files or not map_files:
        print(f"no squares in {CELLS if not files else small}; run `python -m pipeline tiles` first", file=sys.stderr)
        return 1
    problems = release_problems(CELLS.parent)
    if problems:
        print("nothing published: public/data/us isn't one whole merge. Run `python -m pipeline tiles` again.", file=sys.stderr)
        for p in problems:
            print(f"  {p}", file=sys.stderr)
        return 1
    far = CELLS.with_name("far")
    far_files = sorted(far.rglob("*.pbf"))
    if not far_files:
        print(f"no zoomed-out tiles in {far}; run `python -m pipeline far` first", file=sys.stderr)
        return 1
    generated = json.loads((CELLS.parent / "index.json").read_text(encoding="utf-8")).get("generated") or dt.date.today().isoformat()

    for name, group in (("cells", files), ("map", map_files)):
        out = dest / name
        if out.exists():
            shutil.rmtree(out)
        out.mkdir()
        for f in group:
            shutil.copy2(f, out / f.name)
    shutil.rmtree(dest / "far", ignore_errors=True)
    shutil.copytree(far, dest / "far")
    (dest / ".nojekyll").touch()
    keep_from_remote(dest)

    git(dest, "checkout", "-q", "--orphan", "publish")
    git(dest, "add", "-A")
    git(dest, "commit", "-q", "-m", f"Road squares ({len(files)} files, generated {generated})")
    git(dest, "branch", "-q", "-D", "main")
    git(dest, "branch", "-q", "-m", "main")
    size = sum(f.stat().st_size for f in [*files, *map_files, *far_files]) / 1e6
    print(f"{len(files)} squares and {len(map_files)} for the map, {size:.0f} MB, committed in {dest}")
    if not args.no_push:
        git(dest, "push", "-q", "--force", "origin", "main")
        print("pushed; GitHub Pages updates in a minute or two")
    return 0


if __name__ == "__main__":
    sys.exit(main())
