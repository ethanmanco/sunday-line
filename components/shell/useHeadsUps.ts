"use client";

import { useCallback, useEffect, useState } from "react";
import type { Bounds } from "@/lib/roads";
import { loadHeadsUps, type HeadsUp } from "@/lib/headsUps";

/** Live heads-ups in view (11.39, split from MapShell in 13.24), refreshed every two minutes. */
export function useHeadsUps(bounds: Bounds | null) {
  const [headsUps, setHeadsUps] = useState<HeadsUp[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 120000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!bounds || bounds[2] - bounds[0] > 6) {
      setHeadsUps([]);
      return;
    }
    let live = true;
    const pad = 0.2;
    const timer = setTimeout(() => {
      loadHeadsUps([bounds[0] - pad, bounds[1] - pad, bounds[2] + pad, bounds[3] + pad]).then((h) => live && setHeadsUps(h));
    }, 600);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [bounds, tick]);
  /** Load them again now (after posting, voting, or removing one). */
  const refresh = useCallback(() => setTick((n) => n + 1), []);
  return { headsUps, refresh };
}
