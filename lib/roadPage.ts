// What a road's page says to search engines, and the links at its bottom
// (plan 192): a few good roads near it, and its state's and city's pages.

import { SITE_URL } from "./config";
import { cityPages, cityPath, type CitiesFile, type CityRoad } from "./cityPages";
import { fullTitle } from "./nicknames";
import { decodePolyline } from "./polyline";
import { haversineMi, lengthMi } from "./roads";
import { statePages, statePath, STATES_PATH, type StatesFile } from "./statePages";
import type { Road } from "./types";

/** Roads and cities farther than this (miles, straight line) aren't "nearby". */
const NEAR_MI = 60;

/** "near Bass, Arkansas". Empty when neither is known. */
function place(r: Pick<Road, "near" | "state">): string {
  const state = r.state && !r.near?.endsWith(r.state) ? r.state : null;
  if (r.near) return ` near ${r.near}${state ? `, ${state}` : ""}`;
  return state ? ` in ${state}` : "";
}

/** " Speed limit 35 mph, estimated." A limit nobody has confirmed from a sign says so. */
function limitText({ min, max, units, source }: Road["speed"]): string {
  if (min === null || max === null) return "";
  const how = { posted: "", state_default: ", the state default", estimated: ", estimated" }[source] ?? ", partly estimated";
  return ` Speed limit ${min === max ? min : `${min} to ${max}`} ${units}${how}.`;
}

const plainName = (r: Road): string => fullTitle({ ...r, near: null });

/** The page's title: "Arkansas Dragon (AR 123) near Bass, Arkansas". */
export const roadPageTitle = (r: Road): string => `${plainName(r)}${place(r)}`;

/** The line under it in search results and link previews, as a sentence. */
export function roadPageDescription(r: Road): string {
  const mi = lengthMi(r).toFixed(1);
  const kind = r.category === "drivers" ? "driving and motorcycle road" : r.category === "gravel" ? "gravel or dirt road" : "road";
  return (
    `${plainName(r)} is ${/^(8|11\.|18\.)/.test(mi) ? "an" : "a"} ${mi} mile ${kind}${place(r)}, rated ${r.scores.overall} out of 100 ` +
    `and ${r.scores.twisty} for twistiness.${limitText(r.speed)} See its map, curves, and directions.`
  );
}

/** A road as its link shows it. */
export interface NearbyRoad { id: string; title: string; near: string | null; length_m: number; overall: number }
export interface PageLink { name: string; href: string }
export interface RoadMore { roads: NearbyRoad[]; state: PageLink | null; city: PageLink | null }

export interface ListedRoad { road: CityRoad; at: [number, number] }

/**
 * The roads the site puts forward: the home list, and the state and city
 * pages'. The sitemap has these, and road pages link only to these, so a
 * search engine following links never walks all 306,637 roads.
 */
export function listedRoads(top: { roads: Road[] }, states: StatesFile, cities: CitiesFile): ListedRoad[] {
  const all = new Map<string, CityRoad>();
  for (const r of [...top.roads, ...Object.values(states.states).flatMap((s) => s.roads), ...Object.values(cities.roads)]) {
    if (!all.has(r.id)) all.set(r.id, r);
  }
  return [...all.values()].map((road) => ({ road, at: decodePolyline(road.line)[0] as [number, number] }));
}

/** The closest few and the best few near a road, closest first. Each name once. */
export function nearbyRoads(r: Pick<Road, "id" | "name" | "start">, listed: ListedRoad[], each = 3): NearbyRoad[] {
  const around = listed
    .filter((o) => o.road.id !== r.id && Math.abs(o.at[1] - r.start[1]) < 1)
    .map(({ road, at }) => ({ road, mi: haversineMi(r.start, at) }))
    .filter((o) => o.mi <= NEAR_MI)
    .sort((a, b) => a.mi - b.mi || a.road.id.localeCompare(b.road.id));
  const names = new Set([r.name]);
  const picked: typeof around = [];
  const take = (from: typeof around, upTo: number) => {
    for (const o of from) {
      if (picked.length >= upTo) return;
      if (names.has(o.road.name)) continue;
      names.add(o.road.name);
      picked.push(o);
    }
  };
  take(around, each);
  // A closer road gets a small edge, as on the city pages.
  const rank = (o: (typeof around)[number]) => o.road.scores.overall - o.mi / 2;
  take([...around].sort((a, b) => rank(b) - rank(a)), each * 2);
  return picked
    .sort((a, b) => a.mi - b.mi)
    .map(({ road: o }) => ({
      id: o.id, title: fullTitle({ ...o, near: null }), near: o.near, length_m: o.length_m, overall: o.scores.overall,
    }));
}

/** Everything at the bottom of a road's page. */
export function roadMore(r: Road, listed: ListedRoad[], states: StatesFile, cities: CitiesFile): RoadMore {
  const state = statePages(states).find((s) => s.name === r.state);
  let city: PageLink | null = null, best = NEAR_MI;
  for (const c of cityPages(cities)) {
    const mi = haversineMi(r.start, [c.lng, c.lat]);
    if (mi < best) [best, city] = [mi, { name: c.label, href: cityPath(c) }];
  }
  return { roads: nearbyRoads(r, listed), state: state ? { name: state.name, href: statePath(state) } : null, city };
}

/** Where the page sits, for search engines (schema.org). */
export function roadCrumbs(r: Road, more: RoadMore | null): object {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { name: "All states", href: STATES_PATH },
      ...(more?.state ? [more.state] : []),
      { name: plainName(r), href: `/road/${r.id}` },
    ].map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.name, item: `${SITE_URL}${x.href}` })),
  };
}
