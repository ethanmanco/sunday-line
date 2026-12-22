"use client";

import { useCallback, useEffect, useState } from "react";
import { loadIndex, loadLightCell } from "./roadData";
import { getSupabase, type Profile } from "./supabase";
import { areaAndNeighbors, countUsable, ENOUGH_IN_AREA, pickLine, thisSunday, type SundayLine } from "./sundayLine";
import { useOnReturn } from "./useOnReturn";

/**
 * The week's line for an area (12.0). The area's own square of road data,
 * plus its neighbors when it has few driver's roads, exactly as pickLine
 * expects, so everyone in the area gets the same line. The map's small squares
 * (plan 69): they hold every driver's road, and the map often has them already.
 * Undefined while loading.
 */
export function useSundayLine(area: string | null): SundayLine | null | undefined {
  const [line, setLine] = useState<SundayLine | null | undefined>(undefined);
  useEffect(() => {
    if (!area) return;
    let live = true;
    setLine(undefined);
    const sunday = thisSunday();
    (async () => {
      const index = await loadIndex();
      const has = (k: string) => Boolean(index.cells?.[k]);
      let roads = has(area) ? await loadLightCell(area) : [];
      if (countUsable(roads) < ENOUGH_IN_AREA) {
        const keys = areaAndNeighbors(area).filter(has);
        roads = (await Promise.all(keys.map((k) => loadLightCell(k).then((rs) => rs.map((r) => ({ ...r, cell: k })))))).flat();
      } else roads = roads.map((r) => ({ ...r, cell: area }));
      if (live) setLine(pickLine(roads, area, sunday));
    })().catch(() => live && setLine(null));
    return () => {
      live = false;
    };
  }, [area]);
  return line;
}

export interface Going {
  count: number;
  me: boolean;
  people: Profile[];
}

/** Who's in for a Sunday and area. Null until it loads, or if the database isn't there. */
export function useGoing(sunday: string, area: string | null, signedIn: boolean) {
  const [going, setGoing] = useState<Going | null>(null);
  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !area) return;
    const { data, error } = await sb.rpc("sunday_line_people", { p_sunday: sunday, p_area: area });
    if (error || !Array.isArray(data) || !data.length) return setGoing(null);
    const rows = data as { going: number; me: boolean; username: string | null; display_name: string | null; avatar_path: string | null; avatar_preset: string | null }[];
    setGoing({
      count: rows[0].going,
      me: rows[0].me,
      people: rows.filter((r) => r.username).map((r) => ({
        username: r.username, display_name: r.display_name ?? r.username, avatar_path: r.avatar_path, avatar_preset: r.avatar_preset,
      }) as Profile),
    });
  }, [sunday, area]);
  useEffect(() => {
    load();
  }, [load, signedIn]);
  useOnReturn(load, Boolean(area));
  return { going, reload: load };
}
