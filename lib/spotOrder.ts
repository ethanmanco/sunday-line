/**
 * Where saved and members' roads go in the road list (plan 129): in among the
 * scored roads, by the same score the list shows for them. They used to come
 * after every road, whatever they scored. Places, and roads with no score yet,
 * still go last, nearest first.
 */
import { decodePolyline } from "./polyline";
import type { ListItem } from "./mapShell";
import { sortKey, type Filters } from "./roads";
import { lineMiles, type RoadScore, type Spot } from "./spots";
import { spotStretch, type StretchModel } from "./stretch";
import type { LoadedRoad, Scores } from "./types";

/** A road spot's scores: its part of the scored road it's on, or its own from a request. Null if there are none. */
export function spotScores(spot: Spot, road: LoadedRoad | null | undefined, own: RoadScore | null | undefined, model: StretchModel | null | undefined): Scores | null {
  if (spot.kind !== "road") return null;
  if (road) return spotStretch(spot, road, model)?.scores ?? road.scores;
  return own?.status === "done" && own.scores ? (own.scores as unknown as Scores) : null;
}

/** `roads` are in order already, and `spots` nearest first. */
export function mixSpots(roads: ListItem[], spots: Extract<ListItem, { kind: "spot" }>[], f: Pick<Filters, "sort" | "view">, scoresOf: (s: Spot) => Scores | null): ListItem[] {
  const { sort, view } = f;
  if (sort === "distance") return [...roads, ...spots].sort((a, b) => a.distance - b.distance);
  // Bounties ask for ratings of the listed roads, so those stay on top.
  if (view === "bounties") return [...roads, ...spots];
  const keyOf = (scores: Scores, miles: number) => {
    const k = sortKey({ scores, length_m: miles * 1609.344 }, sort);
    return Number.isFinite(k) ? k : 1;
  };
  const rated: { item: ListItem; key: number }[] = [];
  const rest: ListItem[] = [];
  for (const item of spots) {
    const scores = scoresOf(item.spot);
    if (scores && item.spot.line) rated.push({ item, key: keyOf(scores, lineMiles(decodePolyline(item.spot.line))) });
    else rest.push(item);
  }
  rated.sort((a, b) => a.key - b.key);
  const out: ListItem[] = [];
  let i = 0;
  for (const r of roads) {
    const key = r.kind === "road" ? sortKey(r.road, sort) : 0;
    while (i < rated.length && rated[i].key < key) out.push(rated[i++].item);
    out.push(r);
  }
  return [...out, ...rated.slice(i).map((x) => x.item), ...rest];
}
