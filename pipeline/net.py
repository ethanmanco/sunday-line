"""HTTP setup shared by the pipeline's downloads.

Two User-Agent strings, on purpose: the bulk pipeline (state runs, reference
checks, photo and surface clips) identifies as USER_AGENT, and the on-request
road scorer (pipeline.score_line, run hourly by GitHub Actions) identifies as
SCORER_USER_AGENT with a contact link. Public servers (Overpass, USGS, DOT)
see them as two different clients, so they stay separate.
"""
from __future__ import annotations

import time
import urllib.request

USER_AGENT = "sunday-line-data-pipeline/0.1 (open source road scoring)"
SCORER_USER_AGENT = "SundayLine-road-scorer/1.0 (+https://sundayline.app)"


def use_system_certs() -> None:
    """Use the operating system's certificate store (Python's own can be stale)."""
    try:
        import truststore

        truststore.inject_into_ssl()
    except ImportError:  # pragma: no cover
        pass


def get_with_retry(url: str, *, tries: int, wait, timeout: float, data: bytes | None = None,
                   user_agent: str = USER_AGENT, read=None, retry_on=(Exception,), retry_if=None):
    """Request url, trying up to `tries` times.

    After a failed attempt (an exception in retry_on for which retry_if, if
    given, says yes) it sleeps wait(attempt) seconds (attempt counts from 0)
    and tries again. Any other exception, or a failure on the last attempt, is
    raised as is, with no sleep. `read` turns the open response into the
    result (inside the retry, so a bad body is retried too); the default
    returns the raw bytes.
    """
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": user_agent})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read() if read is None else read(resp)
        except retry_on as e:
            if attempt == tries - 1 or (retry_if is not None and not retry_if(e)):
                raise
            time.sleep(wait(attempt))
    raise RuntimeError("unreachable")
