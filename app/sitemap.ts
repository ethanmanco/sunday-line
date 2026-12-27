import { readFileSync } from "node:fs";
import path from "node:path";
import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";
import { cityPages, cityPath, type CitiesFile } from "@/lib/cityPages";
import { statePages, statePath, STATES_PATH, type StatesFile } from "@/lib/statePages";

// The sitemap (11.67): the main pages, the state and city pages, and the top-rated
// roads, all at the https address, so search engines list the right one.
export default function sitemap(): MetadataRoute.Sitemap {
  const pages: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/about`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/demo`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/groups`, changeFrequency: "weekly", priority: 0.5 },
  ];
  try {
    const states = JSON.parse(readFileSync(path.join(process.cwd(), "public", "data", "us", "states.json"), "utf8")) as StatesFile;
    pages.push({ url: `${SITE_URL}${STATES_PATH}`, changeFrequency: "monthly", priority: 0.8 });
    for (const s of statePages(states)) pages.push({ url: `${SITE_URL}${statePath(s)}`, changeFrequency: "monthly", priority: 0.8 });
  } catch {
    // No state list in this build.
  }
  try {
    const cities = JSON.parse(readFileSync(path.join(process.cwd(), "public", "data", "us", "cities.json"), "utf8")) as CitiesFile;
    for (const c of cityPages(cities)) pages.push({ url: `${SITE_URL}${cityPath(c)}`, changeFrequency: "monthly", priority: 0.7 });
  } catch {
    // No city list in this build.
  }
  try {
    const top = JSON.parse(readFileSync(path.join(process.cwd(), "public", "data", "us", "top.json"), "utf8")) as { roads: { id: string }[] };
    for (const r of top.roads) pages.push({ url: `${SITE_URL}/road/${r.id}`, changeFrequency: "monthly", priority: 0.6 });
  } catch {
    // No road data in this build: the main pages are enough.
  }
  return pages;
}
