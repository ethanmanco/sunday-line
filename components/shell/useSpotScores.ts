"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { intersects, type Bounds } from "@/lib/roads";
import { ROAD_SCORE_COLUMNS, spotsBbox, type RoadScore, type Spot } from "@/lib/spots";
import { getSupabase } from "@/lib/supabase";
import { findSpotRoad, findSpotRoadLight } from "@/lib/spotRoad";
import { BLOCKS_BELOW, type RoadOnMap } from "@/lib/roadData";

/**
 * Scores for road spots on the map (split from MapShell, 13.24): the scored
 * road each one sits on, or its on-request score (11.27) when it isn't on one.
 */
const SPOT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Spots looked up at a time: the ones in view, or the first of a page's list when its map is zoomed way out. */
const MAX_IN_VIEW = 60;
const MAX_LISTED = 24;

const squareOf = (s: Spot) => `${Math.floor(s.lat)}_${Math.floor(s.lng)}`;

/** `listed`: the spots are a page's own list (Your spots, a group), which shows each one's score at any zoom. */
export function useSpotScores(mapSpots: Spot[], selectedSpot: Spot | null, bounds: Bounds | null, listed: boolean) {
  // Which scored road each road-spot sits on (null: none; missing: not looked up yet).
  const [spotRoads, setSpotRoads] = useState<Record<string, RoadOnMap | null>>({});
  const checkingRoads = useRef(new Set<string>());
  const waiting = useRef(new Set<string>());
  /** Opened spots, which show everything about their road; the others only need its score. */
  const checkingFull = useRef(new Set<string>());
  const [roadScores, setRoadScores] = useState<Record<string, RoadScore>>({});
  const loadedScores = useRef(new Set<string>());

  /** The scored road a spot sits on (null: none), or undefined if its road square didn't load. */
  const look = useCallback(async (s: Spot, full: boolean): Promise<RoadOnMap | null | undefined> => {
    const asked = full ? [checkingRoads.current, checkingFull.current] : [checkingRoads.current];
    asked.forEach((set) => set.add(s.id));
    try {
      const r = await (full ? findSpotRoad(s) : findSpotRoadLight(s));
      // One that was opened meanwhile keeps its full road.
      setSpotRoads((m) => (!full && m[s.id] && !m[s.id]!.light ? m : { ...m, [s.id]: r }));
      return r;
    } catch {
      asked.forEach((set) => set.delete(s.id)); // No signal: looked for again when the map moves.
      return undefined;
    }
  }, []);
  const findRoad = useCallback((s: Spot) => look(s, true), [look]);

  // Find the scored road under each road-spot in view (once each). Each one needs
  // its road square, up to half a megabyte, so: only once the view is down
  // to a region (a page's own list: its first ones at any zoom), one at a time, and
  // the ones in the same square together. The open spot doesn't wait its turn.
  const line = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (selectedSpot?.kind === "road" && !checkingFull.current.has(selectedSpot.id)) findRoad(selectedSpot);
    if (!bounds) return;
    const wide = bounds[2] - bounds[0] > BLOCKS_BELOW;
    if (wide && !listed) return;
    const wanted = wide ? mapSpots.filter((s) => s.kind === "road").slice(0, MAX_LISTED) : mapSpots.filter((s) => {
      const box = s.kind === "road" ? spotsBbox([s]) : null;
      return box && intersects(box, bounds);
    }).slice(0, MAX_IN_VIEW);
    const next = wanted.filter((s) => !checkingRoads.current.has(s.id) && !waiting.current.has(s.id))
      .sort((a, b) => squareOf(a).localeCompare(squareOf(b)));
    for (const s of next) {
      waiting.current.add(s.id);
      line.current = line.current.then(async () => {
        waiting.current.delete(s.id);
        if (!checkingRoads.current.has(s.id)) await look(s, false);
      });
    }
  }, [mapSpots, selectedSpot, bounds, listed, findRoad, look]);

  // On-request scores already saved for these roads. Asked for at once, so a
  // scored road never looks unscored while its square is still to come.
  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    const ids = [...new Set([...mapSpots, ...(selectedSpot ? [selectedSpot] : [])]
      // Only saved spots have on-request scores; route roads and meet stops on the map use stand-in ids.
      .filter((s) => s.kind === "road" && SPOT_ID.test(s.id) && !loadedScores.current.has(s.id))
      .map((s) => s.id))];
    for (let i = 0; i < ids.length; i += 100) {
      const some = ids.slice(i, i + 100);
      some.forEach((id) => loadedScores.current.add(id));
      sb.from("road_scores").select(ROAD_SCORE_COLUMNS).in("spot_id", some).then(({ data, error }) => {
        if (error) return some.forEach((id) => loadedScores.current.delete(id));
        const rows = (data as RoadScore[] | null) ?? [];
        if (rows.length) setRoadScores((m) => ({ ...m, ...Object.fromEntries(rows.map((r) => [r.spot_id, r])) }));
      });
    }
  }, [mapSpots, selectedSpot]);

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

  /** A road spot's Overall score: the scored road it sits on, or its own from a request (11.48), as in the lists. */
  const spotScore = useCallback((s: Spot): number | null => {
    if (s.kind !== "road") return null;
    const road = spotRoads[s.id];
    if (road) return road.scores.overall;
    const own = roadScores[s.id];
    return own?.status === "done" && own.scores ? own.scores.overall ?? null : null;
  }, [roadScores, spotRoads]);
  const spotRoad = useCallback((id: string) => spotRoads[id] ?? null, [spotRoads]);
  const roadScore = useCallback((id: string) => roadScores[id] ?? null, [roadScores]);

  /** What's already known about a spot kept on this device, so nothing is looked up for it with no signal (plan 135). */
  const know = useCallback((s: Spot, road: RoadOnMap | null, score: RoadScore | null) => {
    checkingRoads.current.add(s.id);
    checkingFull.current.add(s.id);
    setSpotRoads((m) => ({ ...m, [s.id]: road }));
    if (score) setRoadScores((m) => ({ ...m, [s.id]: score }));
  }, []);

  return { know, spotScore, spotRoad, findRoad, roadScore, reloadRoadScore };
}
