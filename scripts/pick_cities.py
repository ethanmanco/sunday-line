"""Choose the places that get a "best driving roads near <city>" page (plan 168).

    python scripts/pick_cities.py            show what would change
    python scripts/pick_cities.py --write    save pipeline/tables/cities.json

Run by hand, not with a road data update: the list is kept in a file so a page's
address never changes or disappears when the scores do. A place already in the
file always stays. Needs the published road squares (public/data/us/map).

A place gets a page when there are good roads near it and its list isn't mostly
a neighbor's. The biggest cities go first, then the towns people travel to for
the roads (DESTINATIONS), then other cities, then the best roads' own small towns.
"""
from __future__ import annotations

import collections
import json
import math
import sys
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))

from pipeline import reference  # noqa: E402
from pipeline.cities import CENSUS_NAMES, CITIES, CityRoads, load_places, published_drivers  # noqa: E402

# Towns people go to for the roads around them, too small for the population rule.
DESTINATIONS = [
    ("Gatlinburg", "TN"), ("Tellico Plains", "TN"), ("Robbinsville", "NC"), ("Boone", "NC"), ("Bryson City", "NC"), ("Dahlonega", "GA"), ("Helen", "GA"),
    ("Kerrville", "TX"), ("Fredericksburg", "TX"), ("Alpine", "TX"), ("Eureka Springs", "AR"), ("Mena", "AR"), ("Harrison", "AR"), ("Hot Springs", "AR"),
    ("Julian", "CA"), ("Ojai", "CA"), ("Palm Springs", "CA"), ("Malibu", "CA"), ("Monterey", "CA"), ("San Luis Obispo", "CA"), ("Eureka", "CA"), ("Bishop", "CA"),
    ("Marietta", "OH"), ("Athens", "OH"), ("Elkins", "WV"), ("Morgantown", "WV"), ("Charleston", "WV"), ("Lewisburg", "WV"), ("Front Royal", "VA"),
    ("Marion", "VA"), ("Damascus", "VA"), ("Red Lodge", "MT"), ("Kalispell", "MT"), ("Estes Park", "CO"), ("Durango", "CO"), ("Ouray", "CO"),
    ("Colorado Springs", "CO"), ("Steamboat Springs", "CO"), ("Moab", "UT"), ("Jackson", "WY"), ("Cody", "WY"), ("Sheridan", "WY"), ("Coeur d'Alene", "ID"),
    ("Lewiston", "ID"), ("Leavenworth", "WA"), ("Port Angeles", "WA"), ("Hood River", "OR"), ("Astoria", "OR"), ("Coos Bay", "OR"), ("Sedona", "AZ"),
    ("Prescott", "AZ"), ("Flagstaff", "AZ"), ("Show Low", "AZ"), ("Tucson", "AZ"), ("Taos", "NM"), ("Silver City", "NM"), ("Ruidoso", "NM"), ("Burlington", "VT"), ("Rutland", "VT"),
    ("Brattleboro", "VT"), ("North Conway", "NH"), ("Bar Harbor", "ME"), ("Bangor", "ME"), ("Lake Placid", "NY"), ("Ithaca", "NY"), ("Kingston", "NY"),
    ("Newton", "NJ"), ("Wellsboro", "PA"), ("State College", "PA"), ("Galena", "IL"), ("Hayward", "WI"), ("Marquette", "MI"), ("Traverse City", "MI"), ("Decorah", "IA"),
    ("Red Wing", "MN"), ("Branson", "MO"), ("Rapid City", "SD"), ("Hazard", "KY"), ("Berea", "KY"), ("Madison", "IN"), ("Bloomington", "IN"),
    ("Natchez", "MS"), ("Mount Airy", "NC"), ("Greeneville", "TN"), ("Cookeville", "TN"), ("Honolulu", "HI"), ("Hilo", "HI"), ("Kahului", "HI"),
    ("Anchorage", "AK"), ("Fairbanks", "AK"), ("Frederick", "MD"), ("Cumberland", "MD"), ("Wilmington", "DE"),
]
BIG = 400_000
CITY = 50_000
SUBURB_MI = 30


def miles(a, b) -> float:
    k = math.cos(math.radians((a[1] + b[1]) / 2))
    return 69.05 * math.hypot((a[0] - b[0]) * k, a[1] - b[1])


def downtowns(places: list[list]) -> list[list]:
    """The places with the bigger cities and the destinations moved downtown, to
    OpenStreetMap's point for them. The Census point is the middle of the city
    limits: San Francisco's is 34 miles out at sea, Anchorage's 20 miles off."""
    want = [i for i, p in enumerate(places) if p[4] >= CITY or (p[0], p[1]) in DESTINATIONS]
    out = [list(p) for p in places]
    for k in range(0, len(want), 200):
        part = want[k:k + 200]
        nodes = ""
        for i in part:
            name, _, lng, lat, _ = places[i]
            name = CENSUS_NAMES.get(name, name)
            for n in {name, name.replace("St. ", "Saint ")}:
                nodes += f'node["place"~"^(city|town|village|suburb)$"]["name"="{n}"](around:60000,{lat},{lng});'
        found = reference.overpass(f"[out:json][timeout:170];({nodes});out;", f"downtowns-{len(want)}-{k}")["elements"]
        for i in part:
            name = CENSUS_NAMES.get(places[i][0], places[i][0]).replace("St. ", "Saint ")
            same = [e for e in found if e["tags"]["name"].replace("St. ", "Saint ") == name and miles((e["lon"], e["lat"]), places[i][2:4]) < 40]
            if same:
                e = min(same, key=lambda e: (("city", "town", "village", "suburb").index(e["tags"]["place"]), miles((e["lon"], e["lat"]), places[i][2:4])))
                out[i][2:4] = [round(e["lon"], 4), round(e["lat"], 4)]
            else:
                print("  no point on the map, keeping the Census one:", *places[i][:2])
    return out


def choose(places: list[list], roads: CityRoads, kept: list[dict]) -> tuple[list[dict], collections.Counter]:
    chosen, users, why = [], collections.defaultdict(list), collections.Counter()

    def add(c: dict, ids: list[int]) -> None:
        for j in ids:
            users[j].append(len(chosen))
        chosen.append(c)

    def attempt(p, tenth: float, repeat: float) -> str:
        name, st, lng, lat, _ = p
        name = CENSUS_NAMES.get(name, name)
        if any(c["name"] == name and c["st"] == st for c in chosen):
            return "there"
        _, ids, _ = roads.picks(lng, lat)
        if len(ids) < 15 or roads.overall[ids[9]] < tenth:
            return "weak"
        shared = collections.Counter(k for j in ids for k in users[j])
        if shared and shared.most_common(1)[0][1] / len(ids) > repeat:
            return "repeat"
        add({"name": name, "st": st, "lng": lng, "lat": lat}, ids)
        return "ok"

    for c in kept:
        add(c, roads.picks(c["lng"], c["lat"])[1])
    seen: list[list] = []

    def cities(smallest: int, under: float, repeat: float) -> None:
        for p in places:
            if smallest <= p[4] < under:
                # A suburb's page would be its city's page again, under a name fewer people look for.
                suburb = any(q[4] >= 100_000 and miles(p[2:4], q[2:4]) < SUBURB_MI for q in seen)
                seen.append(p)
                why["suburb" if suburb else attempt(p, 55 if p[4] >= 250_000 else 64, repeat)] += 1

    cities(BIG, math.inf, .75)
    find = {(CENSUS_NAMES.get(p[0], p[0]), p[1]): p for p in reversed(places)}
    for d in DESTINATIONS:
        got = attempt(find[d], 60, .75) if d in find else "missing"
        why["destination " + got] += 1
        if got not in ("ok", "there"):
            print("  left out:", *d, got)
    cities(CITY, BIG, .5)
    small = []
    for p in places:
        if 2_000 <= p[4] < CITY:
            n = roads.count_within(p[2], p[3], 25, 80)
            if n >= 15:
                small.append((min(n, 40) * math.log10(p[4]), p))
    for _, p in sorted(small, key=lambda x: -x[0]):
        why["small " + attempt(p, 75, .35)] += 1
    have = {c["st"] for c in chosen}
    for p in places:
        if p[4] >= 20_000 and p[1] not in have and p[1] != "DC" and attempt(p, 50, .7) == "ok":
            have.add(p[1])
            why["only one in its state"] += 1
    return chosen, why


def main() -> int:
    places = downtowns(load_places())
    kept = json.loads(CITIES.read_text(encoding="utf-8"))["cities"] if CITIES.exists() else []
    chosen, why = choose(places, CityRoads(published_drivers()), kept)
    print(len(chosen), "places,", len(chosen) - len(kept), "new;", dict(why))
    print("states:", len({c["st"] for c in chosen}))
    if "--write" in sys.argv:
        chosen.sort(key=lambda c: (c["st"], c["name"]))
        rows = ",\n".join(json.dumps(c, ensure_ascii=False) for c in chosen)
        CITIES.write_text('{"cities": [\n' + rows + "\n]}\n", encoding="utf-8", newline="\n")
        print("wrote", CITIES)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
