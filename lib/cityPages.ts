// The "best driving roads near <city>" pages (/best-driving-roads/<state>/<city>,
// plan 168): each city's picks from public/data/us/cities.json, written by the
// pipeline (pipeline/cities.py) with every road data release.

import { roadHeading } from "./nicknames";
import { countText, listText, stateSlug, STATES_PATH } from "./statePages";
import type { Road } from "./types";

/** A road as cities.json has it: what a row and the small map need. */
export type CityRoad = Pick<Road, "id" | "name" | "ref" | "near" | "state" | "length_m" | "line" | "speed" | "scores">;
/** Road ID, miles to its nearest part, and which way that is. */
type Pick3 = [id: string, miles: number, way: string];

interface CityRow {
  name: string;
  st: string;
  state: string;
  lng: number;
  lat: number;
  /** How far out the list goes. */
  miles: number;
  /** How many driver's roads are that close. */
  drivers: number;
  roads: Pick3[];
  /** Roads with a name people know that didn't make the list, with that name. */
  known: [...Pick3, name: string][];
  towns: [name: string, lng: number, lat: number][];
}

export interface CitiesFile {
  generated: string;
  cities: CityRow[];
  roads: Record<string, CityRoad>;
}

export interface NearRoad {
  road: CityRoad;
  /** What the row is headed with: the name people know, with what the signs say after it. */
  title: string;
  miles: number;
  way: string;
}

export interface CityPage extends Omit<CityRow, "roads" | "known"> {
  slug: string;
  /** "Asheville, NC". */
  label: string;
  roads: NearRoad[];
  known: NearRoad[];
}

/** "Coeur d'Alene" -> "coeur-dalene", "St. Louis" -> "st-louis". */
export const citySlug = (name: string): string => stateSlug(name.replace(/['’]/g, ""));

function named(r: CityRoad, nick?: string): string {
  const title = nick ?? roadHeading(r).title;
  return title === r.name ? r.name : `${title} (${r.ref ?? r.name})`;
}

const pages = new WeakMap<CitiesFile, CityPage[]>();

/** Every city with a page. */
export function cityPages(file: CitiesFile): CityPage[] {
  const made = pages.get(file);
  if (made) return made;
  const all = file.cities.map((c) => ({
    ...c,
    slug: citySlug(c.name),
    label: `${c.name}, ${c.st}`,
    roads: c.roads.map(([id, miles, way]) => ({ road: file.roads[id], title: named(file.roads[id]), miles, way })),
    known: c.known.map(([id, miles, way, nick]) => ({ road: file.roads[id], title: named(file.roads[id], nick), miles, way })),
  }));
  pages.set(file, all);
  return all;
}

export function cityBySlug(file: CitiesFile, state: string, city: string): CityPage | null {
  return cityPages(file).find((c) => c.slug === city && stateSlug(c.state) === state) ?? null;
}

export const cityPath = (c: Pick<CityPage, "state" | "slug">): string => `${STATES_PATH}/${stateSlug(c.state)}/${c.slug}`;

export const citiesInState = (file: CitiesFile, state: string): CityPage[] =>
  cityPages(file).filter((c) => c.state === state).sort((a, b) => a.name.localeCompare(b.name));

/** Miles between two places, near enough for "cities nearby". */
function apart(a: { lng: number; lat: number }, b: { lng: number; lat: number }): number {
  return 69.05 * Math.hypot((a.lng - b.lng) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180), a.lat - b.lat);
}

/** The nearest other cities with a page, within a day's drive. */
export function citiesNearby(file: CitiesFile, c: CityPage, keep = 8): CityPage[] {
  return cityPages(file)
    .filter((o) => o !== c && !(o.slug === c.slug && o.st === c.st))
    .map((o) => ({ o, d: apart(o, c) }))
    .filter((x) => x.d <= 250)
    .sort((a, b) => a.d - b.d)
    .slice(0, keep)
    .map((x) => x.o);
}

export const cityTitle = (c: Pick<CityPage, "label">): string => `Best driving and motorcycle roads near ${c.label}`;

/** "34 miles northwest", or "in town". */
export function awayText(r: Pick<NearRoad, "miles" | "way">): string {
  if (r.miles < 2) return "in town";
  return `${r.miles} miles ${r.way}`;
}

/** The search and share description: how many roads, how close, and the best few. */
export function cityDescription(c: CityPage): string {
  return (
    `The ${c.roads.length} best of ${countText(c.drivers)} rated driving and motorcycle roads within ${c.miles} miles of ${c.label}, ` +
    `led by ${listText(c.roads.slice(0, 3).map((r) => r.title))}. How far, how twisty, and speed limits.`
  );
}

/** The sentences under a city's heading, from its own numbers. */
export function cityIntro(c: CityPage): string[] {
  const best = c.roads[0];
  const closest = c.roads.reduce((a, b) => (b.miles < a.miles ? b : a));
  const out = [
    `The ${c.roads.length} best roads to drive or ride within ${c.miles} miles of ${c.name}, picked from the ${countText(c.drivers)} Sunday Line rates there. A closer road gets a small edge.`,
    closest === best
      ? `${best.title} is both the best and the closest, ${awayText(best)}.`
      : `The best is ${best.title}, ${awayText(best)}. The closest is ${closest.title}, ${awayText(closest)}.`,
  ];
  if (c.roads[Math.min(9, c.roads.length - 1)].road.scores.overall < 65) {
    out.push(`There isn't much twisty road around ${c.name}, so these score lower than the best roads in hillier places.`);
  }
  return out;
}
