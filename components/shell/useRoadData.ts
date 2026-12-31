"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Bounds } from "@/lib/roads";
import type { RegionInfo } from "@/lib/types";
import type { HomeSeed } from "@/lib/serverData";
import {
  decode, keysIn, levelFor, loadBlock, loadFullCell, loadIndex, loadMapCell, loadTop, loadOwnTop, otherKey, releaseMapCells, roadChecks, roadsById, trimCells, US_BBOX, withChecks, type DataIndex, type OwnTop, type RoadChecks, type RoadOnMap,
} from "@/lib/roadData";
import { watchFar } from "@/lib/farRoads";

/** Squares downloading at once: few enough that the nearest finish first. */
const AT_ONCE = 6;
/** Squares that arrive close together go on the map together: each redraw goes through every road. */
const FIRST_MS = 80;
const NEXT_MS = 300;

/** How far a square ("40_-81", or its "-other" part) is from a point. */
const awayFrom = (lon: number, lat: number) => (k: string) => {
  const [la, lo] = k.split("_").map(parseFloat);
  return Math.hypot(la + 0.5 - lat, lo + 0.5 - lon);
};

/**
 * The road data for the map (split from MapShell, 13.24): the whole country,
 * 5-degree blocks for a region, and 1-degree squares when zoomed in, loaded as
 * the view needs them. `selectedId` is the open road, kept even when its square
 * leaves the view. `withOther`: the view shows roads the usual lists leave out.
 * `added`: driver's roads people added, which aren't in the data files (plan 134).
 */
export function useRoadData(seed: HomeSeed | null | undefined, bounds: Bounds | null, selectedId: { current: string | null }, withOther: boolean, own: OwnTop | null, focus?: { bbox: Bounds; key: number } | null, added?: RoadOnMap[]) {
  // Seeded from the page (11.67) so the list shows before the data files load.
  const [index, setIndex] = useState<DataIndex | null>(seed?.index ?? null);
  // Roads loaded so far, by level: top (whole country), 5-degree blocks, 1-degree squares.
  const [topRoads, setTopRoads] = useState<RoadOnMap[]>(() => (seed ? decode(seed.top) : []));
  // Gravel's and Bounties' own lists for the zoomed-out map (plans 96, 100), each loaded once someone picks it that far out.
  const [ownTops, setOwnTops] = useState<Partial<Record<OwnTop, RoadOnMap[]>>>({});
  const [blockRoads, setBlockRoads] = useState<Record<string, RoadOnMap[]>>({});
  const [cellRoads, setCellRoads] = useState<Record<string, RoadOnMap[]>>({});
  // Roads opened from a link or a reload, before their square loads. Kept apart
  // from the squares: put in cellRoads, one road made its square look loaded,
  // so the rest of its roads never came (only the open road showed nearby).
  const [openedRoads, setOpenedRoads] = useState<Record<string, RoadOnMap>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  // Squares and blocks that didn't come (plan 182). Each stays here until it does,
  // so trying again as the map moves doesn't make the message blink.
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const mark = useCallback((key: string, bad: boolean) => setFailed((had) => {
    if (had.has(key) === bad) return had;
    const next = new Set(had);
    if (bad) next.add(key);
    else next.delete(key);
    return next;
  }), []);
  const [farOut, setFarOut] = useState(false);
  useEffect(() => watchFar(setFarOut), []);
  const [tries, setTries] = useState(0);
  const retry = useCallback(() => setTries((n) => n + 1), []);
  useEffect(() => {
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [retry]);

  useEffect(() => {
    loadIndex()
      .then(setIndex)
      .catch(() => setLoadError("The road data didn't load. Check your connection and reload the page."));
    // Opened on a road (a link): the country's best roads wait until the map zooms out (plan 77).
    if (!window.location.pathname.startsWith("/road/")) loadTop().then(setTopRoads).catch(() => {});
    return releaseMapCells;
  }, []);

  // Members' checks come from the database, so the roads don't wait for them:
  // they're drawn as published, and the checks go on when they arrive.
  const [checks, setChecks] = useState<RoadChecks | null>(null);
  useEffect(() => roadChecks.onAnswer(setChecks), []);
  useEffect(() => {
    // As the map moves, so a load that failed is tried again.
    roadChecks.get();
  }, [bounds]);
  // The same object each time for a road, so the open road is found in the list on the map.
  const checked = useMemo(() => {
    const done = new WeakMap<RoadOnMap, RoadOnMap>();
    return (r: RoadOnMap): RoadOnMap => {
      const kinds = checks?.get(r.id);
      if (!kinds) return r;
      const had = done.get(r) ?? withChecks(r, kinds, index?.stretch?.overall);
      done.set(r, had);
      return had;
    };
  }, [checks, index]);

  // The squares the view wants now, and how far one is from its center. A
  // square can arrive after the map has moved on, so it's read on arrival.
  const view = useRef<{ want: string[]; away: (k: string) => number }>({ want: [], away: () => 0 });
  // Squares waiting to go on the map, and when the last ones did.
  const arrived = useRef<{ squares: Record<string, RoadOnMap[]>; timer: ReturnType<typeof setTimeout> | null; last: number }>({ squares: {}, timer: null, last: 0 });
  const addCell = useCallback((key: string, roads: RoadOnMap[]) => {
    const a = arrived.current;
    a.squares[key] = roads;
    a.timer ??= setTimeout(() => {
      const squares = a.squares;
      a.squares = {};
      a.timer = null;
      a.last = Date.now();
      const { want, away } = view.current;
      setCellRoads((m) => trimCells({ ...m, ...squares }, want, away, selectedId.current));
    }, Date.now() - a.last > 1000 ? FIRST_MS : NEXT_MS);
  }, [selectedId]);

  // The squares still to download, nearest first, a few at a time (plan 67). A new
  // view replaces the list, so squares passed on the way aren't downloaded.
  const onMap = useRef(cellRoads);
  onMap.current = cellRoads;
  const waiting = useRef<string[]>([]);
  const coming = useRef(new Set<string>());
  const loadNext = useCallback(() => {
    while (coming.current.size < AT_ONCE && waiting.current.length) {
      const key = waiting.current.shift()!;
      if (onMap.current[key] || arrived.current.squares[key] || coming.current.has(key)) continue;
      coming.current.add(key);
      loadMapCell(key).then((r) => { addCell(key, r); mark(key, false); }).catch(() => mark(key, true)).finally(() => {
        coming.current.delete(key);
        loadNext();
      });
    }
  }, [addCell, mark]);
  useEffect(() => () => {
    waiting.current = [];
  }, []);

  // Load the detail the view needs: blocks for a region, squares when zoomed in.
  useEffect(() => {
    if (!index || !bounds) return;
    const level = levelFor(bounds);
    const away = awayFrom((bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2);
    view.current = { want: [], away };
    waiting.current = [];
    if (level !== "cells") loadTop().then(setTopRoads).catch(() => {});
    // The 5-degree blocks have gravel roads but no bounties.
    if (own && (level === "top" || (level === "blocks" && own === "bounties"))) loadOwnTop(own).then((list) => setOwnTops((m) => (m[own] === list ? m : { ...m, [own]: list }))).catch(() => {});
    if (level === "blocks") {
      for (const key of keysIn(bounds, 5)) {
        if (!index.blocks.includes(key) || blockRoads[key]) continue;
        loadBlock(key).then((r) => { setBlockRoads((m) => ({ ...m, [key]: r })); mark(`block ${key}`, false); }).catch(() => mark(`block ${key}`, true));
      }
    } else if (level === "cells") {
      // Nearest the center first (11.82), so a tall view fills from the middle out.
      const near = keysIn(bounds, 1).filter((k) => index.cells[k]).sort((a, b) => away(a) - away(b)).slice(0, 48);
      const want = withOther ? [...near, ...near.map(otherKey)] : near;
      view.current = { want, away };
      waiting.current = [...want];
      loadNext();
    }
    // Loaded sets only grow; they're checked to skip repeat loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, bounds, withOther, own, tries]);

  // Where the map is about to go (a search, a road): its squares start loading
  // now, during the flight (plan 61). The view only reports where it is once
  // the flight ends, so without this the new place showed the country view's
  // one or two roads per square, then the rest popped in. They go into the
  // loaded set right away; the country view doesn't draw them until it arrives.
  useEffect(() => {
    if (!index || !focus) return;
    const [w, s, e, n] = focus.bbox;
    // The view ends up wider than the place, and taller on a phone.
    const mx = 0.15 + (e - w) * 0.5;
    const my = 0.2 + (n - s) * 0.75;
    const area: Bounds = [w - mx, s - my, e + mx, n + my];
    if (levelFor(area) !== "cells") return;
    const near = awayFrom((w + e) / 2, (s + n) / 2);
    const keys = keysIn(area, 1).filter((k) => index.cells[k]).sort((a, b) => near(a) - near(b)).slice(0, 6);
    // Kept when the loaded set is trimmed, until the new view says what it wants.
    view.current = { want: [...new Set([...keys, ...view.current.want])], away: view.current.away };
    waiting.current = [...keys, ...waiting.current.filter((k) => !keys.includes(k))];
    loadNext();
    // Only a new request starts loads; a new index alone doesn't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.key]);

  // Which squares or blocks the view covers. Panning within them changes
  // nothing, so the roads below aren't rebuilt on every move (11.82).
  const viewKeys = useMemo(() => {
    const level = bounds ? levelFor(bounds) : "top";
    return `${level}:${level === "cells" && bounds ? keysIn(bounds, 1).join(",") : level === "blocks" && bounds ? keysIn(bounds, 5).join(",") : ""}`;
  }, [bounds]);

  // Some of this view's roads didn't come: the map and the list say so, rather than show a few as if they were all.
  const missing = useMemo(() => {
    const [level, list] = viewKeys.split(":");
    const keys = list ? list.split(",") : [];
    if (level === "cells") return keys.some((k) => failed.has(k) || (withOther && failed.has(otherKey(k))));
    return farOut || keys.some((k) => failed.has(`block ${k}`));
  }, [viewKeys, failed, farOut, withOther]);

  // The roads for this view: full squares when zoomed in, lighter sets further out.
  const roads = useMemo((): RoadOnMap[] => {
    const [level, list] = viewKeys.split(":");
    const keys = list ? list.split(",") : [];
    const seen = new Map<string, RoadOnMap>();
    const add = (list: RoadOnMap[] | undefined) => list?.forEach((r) => {
      const had = seen.get(r.id);
      if (!had || (had.light && !r.light)) seen.set(r.id, checked(r));
    });
    if (level === "cells") {
      for (const k of keys) add(cellRoads[k] ?? blockRoads[`${Math.floor(Number(k.split("_")[0]) / 5) * 5}_${Math.floor(Number(k.split("_")[1]) / 5) * 5}`]?.filter((r) => r.cell === k));
      if (withOther) for (const k of keys) add(cellRoads[otherKey(k)]);
      // Loaded squares just past the edge stay on the map (plan 69), so panning
      // back and forth over a square's edge doesn't take them off and send them again.
      const inside = keys.map((k) => k.split("_").map(Number));
      for (const k of Object.keys(cellRoads)) {
        const [lat, lon] = k.split("_").map(parseFloat);
        if ((withOther || !k.endsWith("-other")) && inside.some(([a, o]) => Math.abs(a - lat) <= 1 && Math.abs(o - lon) <= 1)) add(cellRoads[k]);
      }
    } else if (level === "blocks") {
      for (const k of keys) add(blockRoads[k]);
    }
    if (level === "top" || seen.size === 0) add(topRoads);
    if (own && (level === "top" || (level === "blocks" && own === "bounties"))) add(ownTops[own]);
    add(added);
    // Keep the open road even when its square isn't in view (or hasn't loaded yet).
    for (const list of Object.values(cellRoads)) for (const r of list) if (r.id === selectedId.current) add([r]);
    const opened = selectedId.current ? openedRoads[selectedId.current] : undefined;
    if (opened) add([opened]);
    return [...seen.values()];
  }, [viewKeys, topRoads, ownTops, blockRoads, cellRoads, openedRoads, selectedId, checked, withOther, own, added]);

  const byId = useMemo(() => {
    const m = new Map<string, RoadOnMap>();
    for (const list of [added ?? [], topRoads, ...Object.values(ownTops)]) for (const r of list) m.set(r.id, checked(r));
    for (const list of Object.values(blockRoads)) for (const r of list) m.set(r.id, checked(r));
    for (const list of Object.values(cellRoads)) for (const r of list) m.set(r.id, checked(r));
    // Over the light ones: an opened road has all its detail.
    for (const r of Object.values(openedRoads)) m.set(r.id, checked(r));
    return m;
  }, [openedRoads, topRoads, ownTops, blockRoads, cellRoads, checked, added]);

  // The whole country: no home town. Distances run from you, a spot you set, or the map center.
  // (Shaped like the per-region info the app once had, which the panels still read.)
  // The starting view (and the logo's reset) is the mainland: the data's own box
  // reaches out to Hawaii, which shrank the lower 48 off to one side.
  const region: RegionInfo | null = useMemo(() => index ? {
    slug: "us", name: "United States", units: "imperial", bbox: US_BBOX,
    home: [(US_BBOX[0] + US_BBOX[2]) / 2, (US_BBOX[1] + US_BBOX[3]) / 2],
    home_name: "the map center", area: "the United States", local_radius_mi: 50,
  } : null, [index]);

  /** Keep a road with all its detail, apart from the map's light ones. */
  const keepRoad = useCallback((r: RoadOnMap) => setOpenedRoads((m) => (m[r.id] ? m : { ...m, [r.id]: r })), []);
  /**
   * A road with all its detail, to open it: the map's roads are light, so this
   * loads the full square and keeps the one road. The light road if that didn't
   * load; null for a road that isn't in the data.
   */
  const fullRoad = useCallback(async (id: string, cell?: string): Promise<RoadOnMap | null> => {
    const r = byId.get(id);
    if (r && !r.light) return r;
    let full: RoadOnMap | undefined;
    if (r?.cell) full = (await loadFullCell(r.cell).catch(() => null))?.find((x) => x.id === id);
    // Only on the zoomed-out map, whose tiles say which square it's in (plan 86).
    else if (cell) full = (await loadFullCell(cell).catch(() => null))?.find((x) => x.id === id);
    // Not on the map: left out of the list it shows, or somewhere else (a day route's road, the back button).
    if (!full && !r?.cell) full = (await roadsById([id]).catch(() => ({} as Record<string, RoadOnMap>)))[id];
    if (!full) return r ?? null;
    full = r?.cell ? { ...full, cell: r.cell } : full;
    keepRoad(full);
    return full;
  }, [byId, keepRoad]);

  return { index, loadError, missing, retry, tries, roads, byId, region, fullRoad, keepRoad };
}
