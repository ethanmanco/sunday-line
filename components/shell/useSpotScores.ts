"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ROAD_SCORE_COLUMNS, type RoadScore, type Spot } from "@/lib/spots";
import { getSupabase } from "@/lib/supabase";
import { findSpotRoad } from "@/lib/spotRoad";
import type { RoadOnMap } from "@/lib/roadData";

/**
 * Scores for road spots on the map (split from MapShell, 13.24): the scored
 * road each one sits on, or its on-request score (11.27) when it isn't on one.
 */
const SPOT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function useSpotScores(mapSpots: Spot[], selectedSpot: Spot | null) {
  // Which scored road each road-spot sits on (null: none).
  const [spotRoads, setSpotRoads] = useState<Record<string, RoadOnMap | null>>({});
  const checkingRoads = useRef(new Set<string>());
  const [roadScores, setRoadScores] = useState<Record<string, RoadScore>>({});
  const loadedScores = useRef(new Set<string>());

  // Find the scored road under each road-spot on the map (once each).
  useEffect(() => {
    const list = [...mapSpots, ...(selectedSpot ? [selectedSpot] : [])].filter((s) => s.kind === "road" && !checkingRoads.current.has(s.id)).slice(0, 60);
    for (const s of list) {
      checkingRoads.current.add(s.id);
      findSpotRoad(s).then((r) => setSpotRoads((m) => ({ ...m, [s.id]: r }))).catch(() => {});
    }
  }, [mapSpots, selectedSpot]);

  // Drawn roads that aren't on a scored road: fetch any on-request scores.
  useEffect(() => {
    const ids = [...mapSpots, ...(selectedSpot ? [selectedSpot] : [])]
      // Only saved spots have on-request scores; route roads and meet stops on the map use stand-in ids.
      .filter((s) => s.kind === "road" && SPOT_ID.test(s.id) && spotRoads[s.id] === null && !loadedScores.current.has(s.id))
      .map((s) => s.id);
    if (!ids.length) return;
    ids.forEach((id) => loadedScores.current.add(id));
    const sb = getSupabase();
    sb?.from("road_scores").select(ROAD_SCORE_COLUMNS).in("spot_id", ids.slice(0, 100)).then(({ data }) => {
      const rows = (data as RoadScore[] | null) ?? [];
      if (rows.length) setRoadScores((m) => ({ ...m, ...Object.fromEntries(rows.map((r) => [r.spot_id, r])) }));
    });
  }, [mapSpots, selectedSpot, spotRoads]);

  const reloadRoadScore = useCallback(async (id: string) => {
    const sb = SPOT_ID.test(id) ? getSupabase() : null;
    const { data } = sb ? await sb.from("road_scores").select(ROAD_SCORE_COLUMNS).eq("spot_id", id).maybeSingle() : { data: null };
    setRoadScores((m) => {
      const next = { ...m };
      if (data) next[id] = data as RoadScore;
      else delete next[id];
      return next;
    });
  }, []);

  /** A road spot's Overall score: scored on request, or the scored road it sits on (11.48). */
  const spotScore = useCallback((s: Spot): number | null => {
    if (s.kind !== "road") return null;
    const own = roadScores[s.id];
    if (own?.status === "done" && own.scores) return own.scores.overall ?? null;
    return spotRoads[s.id]?.scores.overall ?? null;
  }, [roadScores, spotRoads]);
  const spotRoad = useCallback((id: string) => spotRoads[id] ?? null, [spotRoads]);
  const roadScore = useCallback((id: string) => roadScores[id] ?? null, [roadScores]);

  return { spotScore, spotRoad, roadScore, reloadRoadScore };
}
