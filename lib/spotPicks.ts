// Adding saved spots to a group (plan 72): which of your spots can go in, and
// what to say afterward. A saved road is one spot; a group links to it, so
// adding it never makes a copy.

import type { SupabaseClient } from "@supabase/supabase-js";
import { dbSays } from "./dbErrors";
import type { RouteStop } from "./dayRoute";
import { decodePolyline } from "./polyline";
import { lineMiles, type Spot, type SpotLink } from "./spots";
import type { Database } from "./supabase";

/** Your own spot, with the groups it's in. */
export type MySpot = Spot & { links: SpotLink[] };
export const MY_SPOT_COLUMNS = "*, links:spot_groups(group_id, status)";

/** Why a saved spot can't be added: it's in, it's waiting, someone else added that road, or a private group has it. */
export type PickBlock = "here" | "waiting" | "sameRoad" | "private";
export const BLOCK_TEXT: Record<PickBlock, string> = {
  here: "Already in the group",
  waiting: "Waiting for a manager",
  sameRoad: "Another member already added this road",
  private: "In a private group, so it can't go in a public one",
};

/** How many go in at once. Each suggestion notifies every manager, so members send fewer. */
export const MAX_PICKS = { manager: 50, member: 10 } as const;

/** The same road and the same stretch of it (null for places, and for traced or drawn roads). */
export function stretchKey(s: Pick<Spot, "kind" | "road_id" | "start_frac" | "end_frac">): string | null {
  return s.kind === "road" && s.road_id ? `${s.road_id}:${s.start_frac ?? 0}:${s.end_frac ?? 1}` : null;
}

/** Your spots for a group's picker: the ones that can go in first, each in the order given. */
export function pickRows(mine: MySpot[], group: { id: string; visibility: string }, inGroup: Spot[], privateGroups: Set<string>): { spot: MySpot; block: PickBlock | null }[] {
  const taken = new Set(inGroup.map(stretchKey).filter(Boolean));
  const rows = mine.map((spot) => {
    const link = spot.links.find((l) => l.group_id === group.id);
    const key = stretchKey(spot);
    const block: PickBlock | null = link ? (link.status === "proposed" ? "waiting" : "here")
      : key && taken.has(key) ? "sameRoad"
        : group.visibility === "public" && spot.links.some((l) => privateGroups.has(l.group_id)) ? "private"
          : null;
    return { spot, block };
  });
  return [...rows.filter((r) => !r.block), ...rows.filter((r) => r.block)];
}

export interface PickResult { added: string[]; suggested: string[]; failed: string[]; privateOnes: number }

/** Put spots in a group one after another; the ones that fail are named, not lost. */
export async function addSpotsToGroup(sb: SupabaseClient<Database>, ids: string[], groupId: string): Promise<PickResult> {
  const out: PickResult = { added: [], suggested: [], failed: [], privateOnes: 0 };
  for (const id of ids) {
    const { data, error } = await sb.rpc("add_spot_to_group", { p_spot: id, p_group: groupId });
    if (error) {
      out.failed.push(id);
      if (dbSays(error, "privateGroup")) out.privateOnes++;
    } else (data === "accepted" ? out.added : out.suggested).push(id);
  }
  return out;
}

const count = (n: number) => `${n} ${n === 1 ? "spot" : "spots"}`;
export function pickMessage(r: PickResult, groupName: string): string {
  const other = r.failed.length - r.privateOnes;
  return [
    r.added.length ? `Added ${count(r.added.length)} to ${groupName}.` : null,
    r.suggested.length ? `Suggested ${count(r.suggested.length)} to ${groupName}. A manager will accept ${r.suggested.length === 1 ? "it" : "them"}.` : null,
    r.privateOnes ? `${count(r.privateOnes)} in a private group can't go in a public one.` : null,
    other ? `Couldn't add ${count(other)}. Try again.` : null,
  ].filter(Boolean).join(" ");
}

/** A saved road as a stop on a drive (null for places, and roads that aren't one of ours). */
export function spotStop(s: Spot): RouteStop | null {
  if (s.kind !== "road" || !s.road_id || !s.line) return null;
  const line = decodePolyline(s.line);
  if (line.length < 2) return null;
  return { id: s.road_id, name: s.name, near: null, state: null, cell: null, start: line[0], end: line[line.length - 1], line: s.line, miles: lineMiles(line) };
}
