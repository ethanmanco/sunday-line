"""Writing files whole or not at all.

A later step trusts what an earlier one wrote: run_states takes an export as
done, a build reuses the OSM cache, `apply` reads the gravel scores. If a run
stops part way through a write (a crash, a full disk, a closed window), the
file must be the old one or the new one, never half of the new one. So each
is written next to its place and moved in only once it's complete.
"""
from __future__ import annotations

import os
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import IO


@contextmanager
def replace_when_done(path: Path, mode: str = "w", **kwargs) -> Iterator[IO]:
    """Open a file to write that takes `path`'s place only if the block finishes."""
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    try:
        with tmp.open(mode, **kwargs) as f:
            yield f
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def write_text(path: Path, text: str) -> None:
    """Path.write_text, whole or not at all (UTF-8)."""
    with replace_when_done(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)
