"use client";

import { useEffect, useMemo, useState } from "react";
import { camerasAlongEach } from "@/lib/cameras";
import type { RouteStop } from "@/lib/dayRoute";
import { useMapShell } from "@/lib/mapShell";
import { decodePolyline } from "@/lib/polyline";
import type { Bounds } from "@/lib/roads";

type LL = [number, number];

export interface FoundCameras {
  /** How many are along each road, by its ID. A road without a line isn't here. */
  onRoad: Map<string, number>;
  /** Every one of them once: two roads can share a camera where they meet. */
  all: LL[];
}

/** The plate cameras mapped along a route's roads (plan 101), for the list and the map. Null while looking; "failed" if they didn't load. */
export function useRouteCameras(stops: RouteStop[]): FoundCameras | "failed" | null {
  const [found, setFound] = useState<FoundCameras | "failed" | null>(null);
  const setRouteCameras = useMapShell()?.setRouteCameras;
  // A new order is the same roads.
  const key = stops.map((s) => s.id).sort().join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const roads = useMemo(() => stops.filter((s) => s.line), [key]);
  useEffect(() => {
    if (!roads.length) return setFound(null);
    let live = true;
    setFound(null);
    camerasAlongEach(roads.map((s) => decodePolyline(s.line)))
      .then((each) => {
        if (!live) return;
        setFound({
          onRoad: new Map(roads.map((s, i) => [s.id, each[i].length])),
          all: [...new Map(each.flat().map((c) => [c.join(), c])).values()],
        });
      })
      .catch(() => live && setFound("failed"));
    return () => {
      live = false;
    };
  }, [roads]);
  // On the map while the page is open, at any zoom.
  useEffect(() => {
    if (!setRouteCameras || !found || found === "failed") return;
    setRouteCameras(found.all);
    return () => setRouteCameras(null);
  }, [found, setRouteCameras]);
  return found;
}

/** "2 plate cameras", for a road in the list; null when it has none or isn't known. */
export function camerasOn(found: FoundCameras | "failed" | null, id: string): string | null {
  const n = found && found !== "failed" ? found.onRoad.get(id) : 0;
  return n ? `${n} plate ${n === 1 ? "camera" : "cameras"}`.replaceAll(" ", "\u00a0") : null;
}

/** The route's cameras in a sentence or two, and a way to see them on the map. */
export default function RouteCameras({ found, stops }: { found: FoundCameras | "failed" | null; stops: RouteStop[] }) {
  const shell = useMapShell();
  if (!found) return null;
  const n = found === "failed" ? 0 : found.all.length;
  const missed = found === "failed" ? 0 : stops.filter((s) => !found.onRoad.has(s.id)).length;

  function show() {
    if (!shell || found === "failed" || !found?.all.length) return;
    if (shell.isSheet && shell.sheet === "full") shell.setSheet("half");
    const lon = found.all.map((c) => c[0]), lat = found.all.map((c) => c[1]);
    const box: Bounds = [Math.min(...lon) - 0.01, Math.min(...lat) - 0.01, Math.max(...lon) + 0.01, Math.max(...lat) + 0.01];
    shell.fitTo(box);
  }

  return (
    <section className="road-cameras" aria-label="License plate cameras">
      <h2>License plate cameras</h2>
      {found === "failed" ? <p>Couldn&apos;t check this route for cameras. Check your connection and open it again.</p> : (
        <>
          <p>
            {n ? `${n} ${n === 1 ? "camera" : "cameras"} mapped along ${stops.length === 1 ? "this road" : "these roads"}.` : `No cameras mapped along ${stops.length === 1 ? "this road" : "these roads"}.`}
            {missed > 0 && ` ${missed} ${missed === 1 ? "road" : "roads"} couldn't be checked.`}{" "}
            {n > 0 && shell && <button type="button" className="link" onClick={show}>Show on the map</button>}
          </p>
          <p className="fine">
            Counts the route&apos;s own roads. Your maps app picks the way to them and between them, so that part isn&apos;t checked.
            Mapped by volunteers with <a href="https://deflock.org" target="_blank" rel="noopener noreferrer">DeFlock</a>, so some may be missing.
          </p>
        </>
      )}
    </section>
  );
}
