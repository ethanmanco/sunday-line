import { ADDED_ROAD_COLUMNS, asRoad } from "./addedRoads";
import { askLater } from "./askLater";
import type { RoadOnMap } from "./roadData";
import { getSupabase } from "./supabase";

/** Every driver's road people added, read once per visit (plan 134). None while accounts are off or it can't be read. */
export const addedRoads = askLater<RoadOnMap[]>(async () => {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb.from("spots").select(ADDED_ROAD_COLUMNS)
    .eq("kind", "road").eq("public_status", "approved").is("road_id", null).not("reviewed_at", "is", null).eq("score.status", "done").limit(1000);
  if (error) throw error;
  return ((data as unknown[] | null) ?? []).flatMap((row) => asRoad(row) ?? []);
}, [], 5000, 30000);
