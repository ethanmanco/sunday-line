import { preconnect, preload } from "react-dom";
import { version as maplibreVersion } from "maplibre-gl/package.json";
import MapShell from "@/components/MapShell";
import { homeSeed } from "@/lib/serverData";
import { skyNights } from "@/lib/sky";

/** Worked out once for each day this server is up (plan 139). */
let sky: { day: number; nights: ReturnType<typeof skyNights> } | null = null;
function nightsNow() {
  const day = Math.floor(Date.now() / 86_400_000);
  if (sky?.day !== day) sky = { day, nights: skyNights(Date.now()) };
  return sky.nights;
}

/** Pages that sit on the shared map: the road list, roads, profiles, groups, and events. */
export default async function MapLayout({ children }: { children: React.ReactNode }) {
  // The map's helper file (plan 54) starts downloading with the page instead of
  // after the map's own code has loaded and run. The same address as MapView's
  // setWorkerUrl, so the browser keeps one copy (next.config.ts lets it keep it).
  preload(`/maplibre/maplibre-gl-worker.mjs?v=${maplibreVersion}`, { as: "fetch", crossOrigin: "anonymous" });
  // Where the map's roads, streets and hills come from, so the connections are ready (plan 77).
  for (const from of ["https://ethanmanco.github.io", "https://tiles.openfreemap.org", "https://s3.amazonaws.com"]) preconnect(from, { crossOrigin: "anonymous" });
  return <MapShell seed={await homeSeed()} nights={nightsNow()}>{children}</MapShell>;
}
