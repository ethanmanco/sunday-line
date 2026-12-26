import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Places } from "./places";
import { findRoad, movedRoad, once } from "./serverData";
import { linkedTown, readTrip, writeTrip } from "./tripLink";
import type { TripPlace } from "./tripTo";
import type { Road } from "./types";

// What a shared trip's page and preview picture show (plan 163). Everything
// comes from the link and our own files: no route is looked up, so previews
// never use the day's free trip planning.

const loadPlaces = once(async (): Promise<Places> => {
  const file = path.join(/* turbopackIgnore: true */ process.cwd(), "public", "data", "places.json");
  // Names are matched as they're needed, so there's no list of them to make first.
  return { ...(JSON.parse(await readFile(file, "utf8")) as Pick<Places, "places" | "states">), norm: [] };
});

export interface TripPreview {
  /** The link again, tidied. */
  link: string;
  from: TripPlace;
  to: TripPlace;
  extra: number;
  added: number | null;
  roads: Road[];
  miles: number;
}

/** "Knoxville" from "Knoxville, TN". */
export const townOnly = (p: TripPlace) => p.label.split(",")[0];

export async function tripPreview(parts: string[]): Promise<TripPreview | null> {
  const t = readTrip(parts.join("/"));
  if (!t) return null;
  const d = await loadPlaces();
  const from = linkedTown(d, t.from), to = linkedTown(d, t.to);
  if (!from || !to || t.from === t.to) return null;
  // A road a rebuild renamed is found by its new id; one that's gone is left out.
  const found = await Promise.all(t.roads.map(async (id) => (await findRoad(id)) ?? findRoad((await movedRoad(id)) ?? "")));
  const roads = found.filter((r) => r !== null);
  return {
    link: writeTrip(t), from, to, extra: t.extra, roads,
    // With a road missing, the minutes would be for more than what's shown.
    added: roads.length === t.roads.length ? t.added : null,
    miles: roads.reduce((m, r) => m + r.length_m / 1609.344, 0),
  };
}

/** "37 good miles for 55 extra minutes", or null when the link has no roads. */
export function tripLine({ roads, miles, added }: Pick<TripPreview, "roads" | "miles" | "added">): string | null {
  if (!roads.length) return null;
  const good = `${Math.round(miles)} good ${Math.round(miles) === 1 ? "mile" : "miles"}`;
  if (added === null) return good;
  const h = Math.floor(added / 60), m = added % 60;
  const time = added < 60 ? `${added} extra ${added === 1 ? "minute" : "minutes"}` : `${h} h${m ? ` ${m} min` : ""} extra`;
  return added ? `${good} for ${time}` : `${good}, no extra time`;
}
