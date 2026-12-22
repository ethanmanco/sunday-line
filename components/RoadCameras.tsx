"use client";

import { useEffect, useMemo, useState } from "react";
import { camerasAlong } from "@/lib/cameras";
import { useMapShell } from "@/lib/mapShell";
import type { Bounds } from "@/lib/roads";

type LL = [number, number];

/**
 * How many license plate cameras are mapped along this road (plan 73). Nothing
 * shows while it's looking or if the count can't load.
 */
export default function RoadCameras({ line }: { line: LL[] }) {
  const shell = useMapShell();
  const [found, setFound] = useState<LL[] | null>(null);
  // The same road can come again as a new copy once its details load.
  const key = `${line.length}:${line[0]}:${line[line.length - 1]}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const same = useMemo(() => line, [key]);
  useEffect(() => {
    let live = true;
    setFound(null);
    camerasAlong(same).then((c) => live && setFound(c)).catch(() => {});
    return () => {
      live = false;
    };
  }, [same]);
  if (!found) return null;

  function show() {
    if (!shell || !found?.length) return;
    shell.setCameras(true);
    if (shell.isSheet && shell.sheet === "full") shell.setSheet("half");
    const lon = found.map((c) => c[0]), lat = found.map((c) => c[1]);
    const box: Bounds = [Math.min(...lon) - 0.01, Math.min(...lat) - 0.01, Math.max(...lon) + 0.01, Math.max(...lat) + 0.01];
    shell.fitTo(box);
  }

  return (
    <section className="road-cameras" aria-label="License plate cameras">
      <h2>License plate cameras</h2>
      {found.length ? (
        <p>
          {found.length} {found.length === 1 ? "camera" : "cameras"} mapped along this road.{" "}
          {shell && <button type="button" className="link" onClick={show}>Show on the map</button>}
        </p>
      ) : (
        <p>No cameras mapped here.</p>
      )}
      <p className="fine">
        Mapped by volunteers with <a href="https://deflock.org" target="_blank" rel="noopener noreferrer">DeFlock</a>, so some may be missing.
      </p>
    </section>
  );
}
