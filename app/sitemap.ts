import { readFileSync } from "node:fs";
import path from "node:path";
import type { MetadataRoute } from "next";
import { SITE_URL, TRIPS_ON } from "@/lib/config";
import { cityPages, cityPath, type CitiesFile } from "@/lib/cityPages";
import { listedRoads } from "@/lib/roadPage";
import { statePages, statePath, STATES_PATH, type StatesFile } from "@/lib/statePages";
import type { Road } from "@/lib/types";

const read = <T,>(file: string): T | null => {
  try {
    return JSON.parse(readFileSync(path.join(process.cwd(), "public", "data", "us", file), "utf8")) as T;
  } catch {
    return null; // No road data in this build: the main pages are enough.
  }
};

// The sitemap (11.67): the main pages, the state and city pages, and every road
// those and the home list show (plan 192), all at the https address, so search
// engines list the right one. Pages made from the road data carry its date.
export default function sitemap(): MetadataRoute.Sitemap {
  const pages: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/about`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/demo`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/groups`, changeFrequency: "weekly", priority: 0.5 },
  ];
  // Hidden from search until it has a routing key (app/(map)/trip/page.tsx).
  if (TRIPS_ON) pages.push({ url: `${SITE_URL}/trip`, changeFrequency: "monthly", priority: 0.8 });
  const states = read<StatesFile>("states.json") ?? { generated: "", states: {} };
  const cities = read<CitiesFile>("cities.json") ?? { generated: "", cities: [], roads: {} };
  const top = read<{ roads: Road[] }>("top.json") ?? { roads: [] };
  const dated = (date: string) => (date ? { lastModified: date } : {});
  if (states.generated) pages.push({ url: `${SITE_URL}${STATES_PATH}`, ...dated(states.generated), changeFrequency: "monthly", priority: 0.8 });
  for (const s of statePages(states)) pages.push({ url: `${SITE_URL}${statePath(s)}`, ...dated(states.generated), changeFrequency: "monthly", priority: 0.8 });
  for (const c of cityPages(cities)) pages.push({ url: `${SITE_URL}${cityPath(c)}`, ...dated(cities.generated), changeFrequency: "monthly", priority: 0.7 });
  for (const { road } of listedRoads(top, states, cities)) {
    pages.push({ url: `${SITE_URL}/road/${road.id}`, ...dated(states.generated), changeFrequency: "monthly", priority: 0.6 });
  }
  return pages;
}
