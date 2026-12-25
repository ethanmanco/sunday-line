/**
 * Roads people add that count as driver's roads (plan 130). The database keeps
 * the same rule for rep (private.is_added_drivers_road): on the public map, not
 * one of the scored roads already, confirmed by the site admin, and its own
 * score has nothing against it (pipeline/rules.py not_drivers).
 */
import type { RoadScore, Spot } from "./spots";
import type { Scores } from "./types";

/** The public map's spots, with who added each and whether anything keeps it off the driver's list. */
export const PUBLIC_SPOT_COLUMNS =
  "*, owner:profiles!spots_owner_id_fkey(username, display_name), score:road_scores(status, against:details->not_drivers)";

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

/** Rows from PUBLIC_SPOT_COLUMNS, with `drivers` worked out. */
export function publicSpots(rows: unknown): Spot[] {
  type Row = Spot & { score?: { status: string; against?: unknown } | null };
  return ((rows as Row[] | null) ?? []).map(({ score, ...s }) => ({ ...s, drivers: isAddedDrivers(s, score) }));
}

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
