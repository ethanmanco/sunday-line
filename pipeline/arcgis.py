"""Downloads whole layers from states' ArcGIS map servers, checked against each server's own list of records."""
from __future__ import annotations

import json
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from .net import USER_AGENT

PAGE = 1000


def ask(url: str, tries: int = 5, **query) -> dict:
    """The server's JSON. ArcGIS reports errors inside a 200 reply, so those are retried too."""
    data = urllib.parse.urlencode({**query, "f": "json"}).encode()
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers={"User-Agent": USER_AGENT}), timeout=120) as r:
                d = json.load(r)
            if d.get("error"):
                raise ValueError(f"the server reported an error: {str(d['error'])[:200]}")
            return d
        except (OSError, ValueError) as e:
            print(f"  retry: {e}")
            if attempt < tries - 1:
                time.sleep(5 * 2 ** attempt)
    raise RuntimeError("the state's data didn't download; the saved copy is unchanged")


def layer(url: str, fields: list[str], where: str = "1=1", geometry: bool = True, **more) -> list[dict]:
    """Every record in a layer, checked against the server's own list of them.
    `more` goes with each page's request (maxAllowableOffset thins the lines)."""
    listed = ask(url + "/query", where=where, returnIdsOnly="true")
    oid, ids = listed["objectIdFieldName"], sorted(set(listed["objectIds"] or []))  # Missouri's list repeats a few numbers
    size = min(PAGE, ask(url).get("maxRecordCount") or PAGE)

    only = "" if where == "1=1" else f"({where}) AND "  # the Park Service's server refuses "(1=1) AND"

    def page(start: int) -> list[dict]:
        part = ids[start:start + size]
        got = ask(url + "/query", where=f"{only}{oid}>={part[0]} AND {oid}<={part[-1]}", outFields=",".join([oid, *fields]),
                  returnGeometry=str(geometry).lower(), outSR=4326, **more).get("features", [])
        came = {f["attributes"][oid] for f in got}
        if came != set(part):
            raise RuntimeError(f"{url}: {len(part)} records asked for but {len(came)} came; the saved copy is unchanged. Run it again.")
        return got

    with ThreadPoolExecutor(3) as pool:
        return [f for got in pool.map(page, range(0, len(ids), size)) for f in got]
