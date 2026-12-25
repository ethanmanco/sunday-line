import { byState, type StateRoad } from "./addedRoads";
import { spotIdRange } from "./spotRatings";
import { supabaseRest } from "./supabase";

const QUERY = new URLSearchParams({
  select: "id,name,owner:profiles!spots_owner_id_fkey(display_name),score:road_scores!inner(scores,against:details->not_drivers,state:details->>state,limit:details->>speed_limit,miles:details->>miles)",
  kind: "eq.road", public_status: "eq.approved", reviewed_at: "not.is.null", road_id: "is.null", "score.status": "eq.done", limit: "1000",
}).toString();

/**
 * Driver's roads members added, by state, for the state pages (plan 130).
 * Public roads only, read as a signed-out visitor, at most once an hour for the
 * whole site. None if it can't be read: the pages work without them.
 */
export async function addedInState(state: string): Promise<StateRoad[]> {
  if (!supabaseRest) return [];
  try {
    const res = await fetch(`${supabaseRest.url}/rest/v1/spots?${QUERY}`, {
      headers: { apikey: supabaseRest.key }, next: { revalidate: 3600 }, signal: AbortSignal.timeout(8000),
    });
    return res.ok ? byState(await res.json())[state] ?? [] : [];
  } catch {
    return [];
  }
}

/** The public spot behind a road ID that isn't one of the scored roads (plan 134), for links that only know the ID. */
export async function addedSpot(id: string): Promise<string | null> {
  if (!supabaseRest || !/^[a-f0-9]{12}$/.test(id)) return null;
  const [from, to] = spotIdRange(id);
  const q = new URLSearchParams({ select: "id", kind: "eq.road", public_status: "eq.approved", road_id: "is.null", and: `(id.gte.${from},id.lte.${to})`, limit: "1" });
  try {
    const res = await fetch(`${supabaseRest.url}/rest/v1/spots?${q}`, { headers: { apikey: supabaseRest.key }, cache: "no-store", signal: AbortSignal.timeout(5000) });
    return res.ok ? ((await res.json()) as { id: string }[])[0]?.id ?? null : null;
  } catch {
    return null;
  }
}
