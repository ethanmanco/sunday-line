"use client";

import { useEffect, useState } from "react";
import { TO_CONFIRM } from "./addedRoads";
import { getSupabase } from "./supabase";

/** How many submitted roads wait for the site admin (0 for everyone else, without asking). */
export function usePendingSpots(admin: boolean): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const sb = getSupabase();
    if (!admin || !sb) return;
    let live = true;
    sb.from("spots").select("id", { count: "exact", head: true }).or(TO_CONFIRM)
      .then(({ count }) => live && setN(count ?? 0));
    return () => {
      live = false;
    };
  }, [admin]);
  return n;
}
