/**
 * Roads people add that count as driver's roads (plan 130). The database keeps
 * the same rule for rep (private.is_added_drivers_road): on the public map, not
 * one of the scored roads already, confirmed by the site admin, and its own
 * score has nothing against it (pipeline/rules.py not_drivers).
 */
import { decodePolyline } from "./polyline";
import type { RoadOnMap } from "./roadData";
import { spotRatingId } from "./spotRatings";
import { lineMiles, type RoadScore, type Spot } from "./spots";
import type { Scores } from "./types";

/** The public map's spots, with who added each. */
export const PUBLIC_SPOT_COLUMNS = "*, owner:profiles!spots_owner_id_fkey(username, display_name)";

/** What the site admin still has to say yes to: waiting for review, or on the map already and new. */
export const TO_CONFIRM = "public_status.eq.pending,and(public_status.eq.approved,reviewed_at.is.null,kind.eq.road,road_id.is.null)";

type Reviewed = Pick<Spot, "kind" | "road_id" | "public_status" | "reviewed_at">;

/** A road the scored data doesn't have, that the admin said yes to. */
export const isAddedRoad = (s: Reviewed): boolean =>
  s.kind === "road" && !s.road_id && s.public_status === "approved" && Boolean(s.reviewed_at);

export function isAddedDrivers(s: Reviewed, score: { status: string; against?: unknown } | null | undefined): boolean {
  return isAddedRoad(s) && score?.status === "done" && Array.isArray(score.against) && score.against.length === 0;
}

/** The same, from a road's full score. */
export const addedDrivers = (s: Reviewed, score: RoadScore | null | undefined): boolean =>
  isAddedDrivers(s, score && { status: score.status, against: score.details?.not_drivers });

/** What the app asks for to treat a road someone added like any other driver's road (plan 134). */
export const ADDED_ROAD_COLUMNS =
  "id, owner_id, kind, name, description, line, road_id, public_status, reviewed_at, owner:profiles!spots_owner_id_fkey(username, display_name), score:road_scores!inner(status, scores, details)";

const NO_PLACE = { byway: null, tags: [] };

/** A driver's road someone added, in the shape of a scored road. Null if it isn't one. */
export function asRoad(row: unknown): RoadOnMap | null {
  const s = row as Spot & { score: Pick<RoadScore, "status" | "scores" | "details"> | null };
  const d = s.score?.details;
  if (!s.line || !s.score?.scores || !d || !addedDrivers(s, s.score as RoadScore)) return null;
  const coords = decodePolyline(s.line);
  if (coords.length < 2) return null;
  const lon = coords.map((p) => p[0]), lat = coords.map((p) => p[1]);
  const limit = /^(\d+)(?: to (\d+))? mph$/.exec(d.speed_limit ?? "");
  const posted = d.speed_limit_posted_share ?? 0;
  const ft = d.profile_ft ?? [];
  return {
    id: spotRatingId(s.id), name: s.name, ref: null, near: d.near ?? null, state: d.state ?? null,
    status: "community_submitted", category: "drivers", excluded: [], checked: null,
    length_m: (d.miles ?? lineMiles(coords)) * 1609.344, home_mi: 0, scores: s.score.scores as unknown as Scores,
    speed: {
      min: limit ? Number(limit[1]) : null, max: limit ? Number(limit[2] ?? limit[1]) : null, units: "mph",
      source: posted >= 0.8 ? "posted" : posted > 0 ? "partly_estimated" : "estimated",
      text: d.speed_limit ? `${d.speed_limit}${posted >= 0.8 ? " posted" : posted > 0 ? ", partly estimated" : " (estimated)"}` : "limit unknown", note: null,
    },
    surface: { text: d.surface === "paved" ? "paved (tagged)" : "paved", paved: true, gravel: false },
    pavement: { why: d.pavement_why ?? null, maintained_by: null, traffic_aadt: d.traffic ?? null, iri: null },
    elevation: {
      climb_ft: d.climb_ft ?? null, descent_ft: d.descent_ft ?? null, profile_ft: ft,
      min_ft: ft.length > 1 ? Math.min(...ft) : null, max_ft: ft.length > 1 ? Math.max(...ft) : null,
    },
    scenery: { ...NO_PLACE, forest: d.forest ?? 0, water: d.water ?? 0, wetland: 0 },
    stops: { junctions: d.junctions ?? 0, stops: d.stops ?? 0, signals: d.signals ?? 0 },
    start: coords[0], end: coords[coords.length - 1],
    bbox: [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)],
    line: s.line, osm_way_ids: d.way ? [d.way] : [], coords,
    added: { spot: s.id, owner: s.owner_id, by: s.owner ?? null, about: s.description },
  };
}

/**
 * A road's own link. One someone added goes by its spot: the CDN keeps /road/
 * pages for a day, and its owner can take it off the public map at any time.
 */
export const roadPath = (r: Pick<RoadOnMap, "id" | "added">): string => (r.added ? `/?spot=${r.added.spot}` : `/road/${r.id}`);

export interface StateRoad {
  id: string;
  name: string;
  by: string | null;
  scores: Scores;
  limit: string | null;
  miles: number | null;
}

/** Each state's added driver's roads, best first, from the rows the state pages ask for. */
export function byState(rows: unknown): Record<string, StateRoad[]> {
  type Row = {
    id: string; name: string; owner: { display_name: string } | null;
    score: { scores: Scores | null; against: unknown; state: string | null; limit: string | null; miles: string | null } | null;
  };
  const out: Record<string, StateRoad[]> = {};
  for (const r of (rows as Row[] | null) ?? []) {
    const s = r.score;
    if (!s?.scores || !s.state || !Array.isArray(s.against) || s.against.length) continue;
    (out[s.state] ??= []).push({ id: r.id, name: r.name, by: r.owner?.display_name ?? null, scores: s.scores, limit: s.limit, miles: s.miles ? Number(s.miles) : null });
  }
  for (const list of Object.values(out)) list.sort((a, b) => b.scores.overall - a.scores.overall);
  return out;
}
