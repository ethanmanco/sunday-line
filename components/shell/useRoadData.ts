"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Bounds } from "@/lib/roads";
import type { RegionInfo } from "@/lib/types";
import type { HomeSeed } from "@/lib/serverData";
import {
  decode, keysIn, levelFor, loadBlock, loadCell, loadIndex, trimCells, loadTop, US_BBOX, type DataIndex, type RoadOnMap,
} from "@/lib/roadData";

/**
 * The road data for the map (split from MapShell, 13.24): the whole country,
 * 5-degree blocks for a region, and 1-degree squares when zoomed in, loaded as
 * the view needs them. `selectedId` is the open road, kept even when its square
 * leaves the view.
 */
export function useRoadData(seed: HomeSeed | null | undefined, bounds: Bounds | null, selectedId: { current: string | null }) {
  // Seeded from the page (11.67) so the list shows before the data files load.
  const [index, setIndex] = useState<DataIndex | null>(seed?.index ?? null);
  // Roads loaded so far, by level: top (whole country), 5-degree blocks, 1-degree squares.
  const [topRoads, setTopRoads] = useState<RoadOnMap[]>(() => (seed ? decode(seed.top) : []));
  const [blockRoads, setBlockRoads] = useState<Record<string, RoadOnMap[]>>({});
  const [cellRoads, setCellRoads] = useState<Record<string, RoadOnMap[]>>({});
  // Roads opened from a link or a reload, before their square loads. Kept apart
  // from the squares: put in cellRoads, one road made its square look loaded,
  // so the rest of its roads never came (only the open road showed nearby).
  const [openedRoads, setOpenedRoads] = useState<Record<string, RoadOnMap>>({});
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    loadIndex()
      .then(setIndex)
      .catch(() => setLoadError("The road data didn't load. Check your connection and reload the page."));
    loadTop().then(setTopRoads).catch(() => {});
  }, []);

  // Load the detail the view needs: blocks for a region, squares when zoomed in.
  useEffect(() => {
    if (!index || !bounds) return;
    const level = levelFor(bounds);
    if (level === "blocks") {
      for (const key of keysIn(bounds, 5)) {
        if (!index.blocks.includes(key) || blockRoads[key]) continue;
        loadBlock(key).then((r) => setBlockRoads((m) => ({ ...m, [key]: r }))).catch(() => {});
      }
    } else if (level === "cells") {
      // Nearest the center first (11.82), so a tall view fills from the middle out.
      const [cx, cy] = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
      const away = (k: string) => {
        const [la, lo] = k.split("_").map(Number);
        return Math.hypot(la + 0.5 - cy, lo + 0.5 - cx);
      };
      const want = keysIn(bounds, 1).filter((k) => index.cells[k]).sort((a, b) => away(a) - away(b)).slice(0, 48);
      for (const key of want) {
        if (cellRoads[key]) continue;
        loadCell(key).then((r) => setCellRoads((m) => trimCells({ ...m, [key]: r }, want, away, selectedId.current))).catch(() => {});
      }
    }
    // Loaded sets only grow; they're checked to skip repeat loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, bounds]);

  // Which squares or blocks the view covers. Panning within them changes
  // nothing, so the roads below aren't rebuilt on every move (11.82).
  const viewKeys = useMemo(() => {
    const level = bounds ? levelFor(bounds) : "top";
    return `${level}:${level === "cells" && bounds ? keysIn(bounds, 1).join(",") : level === "blocks" && bounds ? keysIn(bounds, 5).join(",") : ""}`;
  }, [bounds]);

  // The roads for this view: full squares when zoomed in, lighter sets further out.
  const roads = useMemo((): RoadOnMap[] => {
    const [level, list] = viewKeys.split(":");
    const keys = list ? list.split(",") : [];
    const seen = new Map<string, RoadOnMap>();
    const add = (list: RoadOnMap[] | undefined) => list?.forEach((r) => {
      const had = seen.get(r.id);
      if (!had || (had.light && !r.light)) seen.set(r.id, r);
    });
    if (level === "cells") {
      for (const k of keys) add(cellRoads[k] ?? blockRoads[`${Math.floor(Number(k.split("_")[0]) / 5) * 5}_${Math.floor(Number(k.split("_")[1]) / 5) * 5}`]?.filter((r) => r.cell === k));
    } else if (level === "blocks") {
      for (const k of keys) add(blockRoads[k]);
    }
    if (level === "top" || seen.size === 0) add(topRoads);
    // Keep the open road even when its square isn't in view (or hasn't loaded yet).
    for (const list of Object.values(cellRoads)) for (const r of list) if (r.id === selectedId.current) add([r]);
    const opened = selectedId.current ? openedRoads[selectedId.current] : undefined;
    if (opened) add([opened]);
    return [...seen.values()];
  }, [viewKeys, topRoads, blockRoads, cellRoads, openedRoads, selectedId]);

  const byId = useMemo(() => {
    const m = new Map<string, RoadOnMap>();
    for (const r of Object.values(openedRoads)) m.set(r.id, r);
    for (const r of topRoads) m.set(r.id, r);
    for (const list of Object.values(blockRoads)) for (const r of list) m.set(r.id, r);
    for (const list of Object.values(cellRoads)) for (const r of list) m.set(r.id, r);
    return m;
  }, [openedRoads, topRoads, blockRoads, cellRoads]);

  // The whole country: no home town. Distances run from you, a spot you set, or the map center.
  // (Shaped like the per-region info the app once had, which the panels still read.)
  // The starting view (and the logo's reset) is the mainland: the data's own box
  // reaches out to Hawaii, which shrank the lower 48 off to one side.
  const region: RegionInfo | null = useMemo(() => index ? {
    slug: "us", name: "United States", units: "imperial", bbox: US_BBOX,
    home: [(US_BBOX[0] + US_BBOX[2]) / 2, (US_BBOX[1] + US_BBOX[3]) / 2],
    home_name: "the map center", area: "the United States", local_radius_mi: 50,
  } : null, [index]);

  /** A road with all its detail, to open it. Zoomed-out roads are light, so this loads the full square. */
  const fullRoad = useCallback(async (id: string, given?: RoadOnMap): Promise<RoadOnMap | null> => {
    let r: RoadOnMap | undefined = given ?? byId.get(id);
    if (r?.light && r.cell) {
      const cell = r.cell;
      const full = await loadCell(cell).catch(() => null);
      if (full) {
        setCellRoads((m) => ({ ...m, [cell]: full }));
        r = full.find((x) => x.id === id) ?? r;
      }
    }
    if (!r) return null;
    if (given && !given.light) setOpenedRoads((m) => (m[id] ? m : { ...m, [id]: given }));
    return r;
  }, [byId]);

  return { index, loadError, roads, byId, region, fullRoad };
}
