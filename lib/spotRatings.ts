import { getSupabase } from "./supabase";
import type { Spot } from "./spots";

/**
 * Ratings for a road on the public map that isn't one of the scored roads
 * (plan 73). They go in the same tables as every other road's, under the first
 * 12 characters of the spot's own ID, which look just like a road ID.
 */
export function spotRatingId(spotId: string): string {
  return spotId.replace(/-/g, "").slice(0, 12).toLowerCase();
}

/**
 * Only roads on the public map, or waiting to be: reviews are public, and a
 * private road's would say something about it to people who can't see it.
 */
export function canRateSpot(s: Pick<Spot, "kind" | "public_status">): boolean {
  return s.kind === "road" && (s.public_status === "approved" || s.public_status === "pending");
}

/** The lowest and highest spot ID a rating ID can stand for. */
export function spotIdRange(id: string): [string, string] {
  const head = `${id.slice(0, 8)}-${id.slice(8, 12)}`;
  return [`${head}-0000-0000-000000000000`, `${head}-ffff-ffff-ffffffffffff`];
}

export interface RatedSpot { id: string; name: string }

/** The spots behind rating IDs that aren't scored roads, by rating ID. Ones you can't see are left out. */
export async function ratedSpots(ids: string[]): Promise<Record<string, RatedSpot>> {
  const sb = getSupabase();
  const ask = ids.filter((id) => /^[a-f0-9]{12}$/.test(id)).slice(0, 60);
  if (!sb || !ask.length) return {};
  const { data } = await sb.from("spots").select("id, name").eq("kind", "road")
    .or(ask.map((id) => { const [a, b] = spotIdRange(id); return `and(id.gte.${a},id.lte.${b})`; }).join(","));
  return Object.fromEntries(((data as RatedSpot[] | null) ?? []).map((s) => [spotRatingId(s.id), s]));
}
