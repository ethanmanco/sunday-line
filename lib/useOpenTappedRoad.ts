"use client";

import { useEffect, useRef } from "react";
import { useMapShell } from "./mapShell";

/**
 * A page's road tapped on the map opens that road (11.87), on route, Sunday
 * Line, event and driven-roads pages. `roadIds` are the page's roads; the tap
 * comes in as a selected spot with the same ID.
 */
export function useOpenTappedRoad(roadIds: readonly string[]) {
  const shell = useMapShell();
  const ids = useRef(roadIds);
  ids.current = roadIds;
  const tapped = shell?.selectedSpotId;
  useEffect(() => {
    if (shell && tapped && ids.current.includes(tapped)) {
      shell.closeSpot();
      shell.selectRoad(tapped);
    }
    // Only when the tapped item changes (the shell is a new object every render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tapped]);
}
