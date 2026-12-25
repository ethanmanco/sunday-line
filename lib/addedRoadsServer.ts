import { byState, type StateRoad } from "./addedRoads";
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
