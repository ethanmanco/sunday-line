"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import PlaceSearch from "./PlaceSearch";
import RouteChip from "./RouteChip";
import SundayLink from "./SundayLink";
import AppBar from "./AppBar";
import type { FocusRequest } from "./MapView";
import { useAuth } from "./AuthProvider";
import ItemCards from "./ItemCards";
import SheetGrip, { HALF, PEEK } from "./SheetGrip";
import SpotEditor from "./spots/SpotEditor";
import { useSpotLayers } from "./SpotLayers";
import {
  type BackTo,
  MapHoverContext, MapShellContext, type ListItem, type LL, type MapShell as Shell, type PickHandlers, type PickState, type SheetState,
} from "@/lib/mapShell";
import { release, shownHeight, slideTo } from "@/lib/sheetMotion";
import { applyFilters, badgeKey, DEFAULT_FILTERS, haversineMi, type Bounds, type Filters } from "@/lib/roads";
import { ROAD_SCORE_COLUMNS, spotsBbox, type RoadScore, type Spot, type SpotKind } from "@/lib/spots";
import { getSupabase, rememberReturn } from "@/lib/supabase";
import type { RoadExtender } from "@/lib/traceRoad";
import HeadsUpCard, { HeadsUpForm } from "./HeadsUpCard";
import { loadHeadsUps, type HeadsUp } from "@/lib/headsUps";
import { findSpotRoad } from "@/lib/spotRoad";
import type { RegionInfo } from "@/lib/types";
import type { HomeSeed } from "@/lib/serverData";
import pre from "./MapShell.module.css";
import { DEFAULT_MAP_STYLE, saveMapStyle, savedMapStyle, type MapTheme } from "@/lib/mapThemes";
import {
  decode, keysIn, levelFor, loadBlock, loadCell, loadIndex, trimCells, loadTop, roadCell, US_BBOX, type DataIndex, type RoadOnMap,
} from "@/lib/roadData";

const MapView = dynamic(() => import("./MapView"), { ssr: false, loading: () => <div className="map map-loading" /> });

const SHEET_MEDIA = "(max-width: 899px) and (orientation: portrait), (max-width: 599px)";

/** The local view around a location: about 50 miles across, the drives near you, not just your street. */
const localView = (ll: LL): Bounds => [ll[0] - 0.45, ll[1] - 0.33, ll[0] + 0.45, ll[1] + 0.33];
const aroundMe = (ll: LL): Bounds => [ll[0] - 0.12, ll[1] - 0.09, ll[0] + 0.12, ll[1] + 0.09];
const metersApart = (a: LL, b: LL) => haversineMi(a, b) * 1609.344;

function spotIn(s: Spot, b: Bounds): boolean {
  const box = spotsBbox([s]);
  if (!box) return false;
  return !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]);
}

/**
 * The map that stays put while people move between the road list, a road, a
 * profile, a group, and an event. Pages render in the panel: a side panel on
 * wide screens and in phone landscape, a sheet from the bottom on phones.
 */
export default function MapShell({ children, seed }: { children: React.ReactNode; seed?: HomeSeed | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, profile } = useAuth();
  // Seeded from the page (11.67) so the list shows before the data files load.
  const [index, setIndex] = useState<DataIndex | null>(seed?.index ?? null);
  // Roads loaded so far, by level: top (whole country), 5-degree blocks, 1-degree squares.
  const [topRoads, setTopRoads] = useState<RoadOnMap[]>(() => (seed ? decode(seed.top) : []));
  const [blockRoads, setBlockRoads] = useState<Record<string, RoadOnMap[]>>({});
  const [cellRoads, setCellRoads] = useState<Record<string, RoadOnMap[]>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [showRoads, setShowRoads] = useState(true);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  // Heads-ups (11.39): live ones in view, the one tapped, and posting a new one.
  const [headsUps, setHeadsUps] = useState<HeadsUp[]>([]);
  const [huSelected, setHuSelected] = useState<string | null>(null);
  const [huPlace, setHuPlace] = useState<"tap" | [number, number] | null>(null);
  const [huTick, setHuTick] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [satellite, setSatellite] = useState(false);
  // The map style (11.63): Relief unless this device picked another.
  const [mapStyle, setMapStyleState] = useState<MapTheme>(DEFAULT_MAP_STYLE);
  useEffect(() => setMapStyleState(savedMapStyle()), []);
  const setMapStyle = useCallback((t: MapTheme) => {
    setMapStyleState(t);
    saveMapStyle(t);
  }, []);
  const [myLocation, setMyLocation] = useState<LL | null>(null);
  // In this page's memory only, like myLocation itself.
  const myLocationLatest = useRef<LL | null>(null);
  myLocationLatest.current = myLocation;
  // Where myLocation came from: the phone's location, or a point picked on the map.
  const [locSource, setLocSource] = useState<"gps" | "set" | "place" | null>(null);
  const locSourceRef = useRef(locSource);
  locSourceRef.current = locSource;
  // A town picked in the search box (11.32). In memory only, like a location.
  const [placeName, setPlaceName] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [focusSpot, setFocusSpotState] = useState<{ id: string; key: number } | null>(null);
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);
  // A spot opened from a link that isn't in the current layers.
  const [linkedSpot, setLinkedSpot] = useState<Spot | null>(null);
  // Which scored road each road-spot sits on (null: none).
  const [spotRoads, setSpotRoads] = useState<Record<string, RoadOnMap | null>>({});
  const checkingRoads = useRef(new Set<string>());
  // On-request scores for drawn roads (11.27).
  const [roadScores, setRoadScores] = useState<Record<string, RoadScore>>({});
  /** A road spot's Overall score: scored on request, or the scored road it sits on (11.48). */
  const spotScore = useCallback((s: Spot): number | null => {
    if (s.kind !== "road") return null;
    const own = roadScores[s.id];
    if (own?.status === "done" && own.scores) return own.scores.overall ?? null;
    return spotRoads[s.id]?.scores.overall ?? null;
  }, [roadScores, spotRoads]);
  const loadedScores = useRef(new Set<string>());
  const [overlay, setOverlay] = useState<{ title: string; spots: Spot[] } | null>(null);
  const [showEverything, setShowEverything] = useState(false);
  const [pick, setPickState] = useState<PickState | null>(null);
  const pickHandlers = useRef<PickHandlers | null>(null);
  const extendRef = useRef<RoadExtender | null>(null);
  const [adding, setAdding] = useState<SpotKind | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [sheet, setSheet] = useState<SheetState>("closed");
  const [backTo, setBackTo] = useState<BackTo | null>(null);
  const [panelWide, setPanelWide] = useState(false);
  const [isSheet, setIsSheet] = useState(false);
  // False until the scripts know the screen (11.67); until then CSS picks the layout.
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  // The sheet's last resting height, and where a drag let go (13.2).
  const sheetH = useRef<number | null>(null);
  const dragFrom = useRef<number | null>(null);
  const [settle, setSettle] = useState(0);
  const layers = useSpotLayers();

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
        loadCell(key).then((r) => setCellRoads((m) => trimCells({ ...m, [key]: r }, want, away, selectedIdRef.current))).catch(() => {});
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
    // Keep the open road even when its square isn't in view.
    for (const list of Object.values(cellRoads)) for (const r of list) if (r.id === selectedIdRef.current) add([r]);
    return [...seen.values()];
  }, [viewKeys, topRoads, blockRoads, cellRoads]);

  useEffect(() => {
    const mq = window.matchMedia(SHEET_MEDIA);
    const update = () => setIsSheet(mq.matches);
    update();
    setMounted(true);
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const home = pathname === "/";
  const onRoad = pathname.startsWith("/road/");
  // Account pages sit in the map panel (11.42); on phones they open as a full sheet.
  const accountPage = /^\/(groups|people|about|notifications|messages|me)(\/|$)/.test(pathname);
  // Swiping these down leaves them for the home map, not a tucked-away strip:
  // account pages, a group's or a person's page, and this Sunday's line.
  const leavesOnMinimize = accountPage || /^\/(g|u)\//.test(pathname) || pathname === "/sunday";
  const lastPath = useRef<string | null>(null);
  useEffect(() => {
    // A selected spot belongs to the page it was picked on.
    if (lastPath.current !== null && lastPath.current !== pathname) setSelectedSpotId(null);
    lastPath.current = pathname;
    setShowEverything(false);
    if (!onRoad) setSelectedId(null);
    // Going anywhere but a road or the line itself ends the way back to it (12.2).
    if (!onRoad && pathname !== "/sunday") setBackTo(null);
    setAdding(null);
    setAddOpen(false);
  }, [pathname, onRoad]);

  useEffect(() => {
    if (isSheet && accountPage) setSheet("full");
  }, [pathname, isSheet, accountPage]);

  const byId = useMemo(() => {
    const m = new Map<string, RoadOnMap>();
    for (const r of topRoads) m.set(r.id, r);
    for (const list of Object.values(blockRoads)) for (const r of list) m.set(r.id, r);
    for (const list of Object.values(cellRoads)) for (const r of list) m.set(r.id, r);
    return m;
  }, [topRoads, blockRoads, cellRoads]);
  // The whole country: no home town. Distances run from you, a spot you set, or the map center.
  // (Shaped like the per-region info the app once had, which the panels still read.)
  // The starting view (and the logo's reset) is the mainland: the data's own box
  // reaches out to Hawaii, which shrank the lower 48 off to one side.
  const region: RegionInfo | null = useMemo(() => index ? {
    slug: "us", name: "United States", units: "imperial", bbox: US_BBOX,
    home: [(US_BBOX[0] + US_BBOX[2]) / 2, (US_BBOX[1] + US_BBOX[3]) / 2],
    home_name: "the map center", area: "the United States", local_radius_mi: 50,
  } : null, [index]);
  // One array until it really moves, so what the pages get stays the same between renders.
  const origin: LL = useMemo(
    () => myLocation ?? (bounds ? [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2] : null) ?? region?.home ?? [-98.5, 39.8],
    [myLocation, bounds, region],
  );
  const originName = locSource === "gps" ? "you" : locSource === "set" ? "your set location" : locSource === "place" && placeName ? placeName : "the map center";
  const scoreKey = badgeKey(filters.view);

  // The list and the cards: roads and spots together, filtered the same way.
  const roadList = useMemo(
    () => (region && showRoads ? applyFilters(roads, filters, origin, bounds) : []),
    // origin comes from myLocation and region
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roads, filters, bounds, region, myLocation, showRoads, origin[0], origin[1]],
  );
  const spotList = useMemo(() => {
    if (!region) return [] as { spot: Spot; distance: number }[];
    return layers.spots
      .map((spot) => ({ spot, distance: haversineMi(origin, [spot.lng, spot.lat]) }))
      .filter((x) => (filters.maxMiles === null || x.distance <= filters.maxMiles) && (!filters.inView || !bounds || spotIn(x.spot, bounds)))
      .sort((a, b) => a.distance - b.distance);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers.spots, filters.maxMiles, filters.inView, bounds, region, myLocation]);
  const items = useMemo((): ListItem[] => {
    const r: ListItem[] = roadList.map((road) => ({ kind: "road", road, distance: haversineMi(origin, road.start) }));
    const s: ListItem[] = spotList.map((x) => ({ kind: "spot", spot: x.spot, distance: x.distance }));
    // Closest first mixes both; score sorts list roads first, then spots by distance.
    return filters.sort === "distance" ? [...r, ...s].sort((a, b) => a.distance - b.distance) : [...r, ...s];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roadList, spotList, filters.sort, myLocation, region]);

  // Distance only counts with a "within N miles" filter, so only then does a
  // new map center (when you haven't set a location) filter the map again.
  const originKey = filters.maxMiles === null ? null : origin.join(",");
  const mapRoads = useMemo(() => {
    if (!region) return [];
    if ((!showRoads || (overlay && !showEverything)) && pick?.mode !== "road") return [];
    const shown = applyFilters(roads, { ...filters, inView: false }, origin, null);
    const sel = selectedId ? byId.get(selectedId) : null;
    if (sel && !shown.includes(sel)) shown.push(sel);
    return shown;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roads, filters.view, filters.maxMiles, filters.minMiles, region, originKey, selectedId, showRoads, overlay, showEverything, pick?.mode]);

  const mapSpots = useMemo(() => {
    if (overlay && !showEverything) return overlay.spots;
    if (overlay) {
      const ids = new Set(overlay.spots.map((s) => s.id));
      return [...overlay.spots, ...layers.spots.filter((s) => !ids.has(s.id))];
    }
    return layers.spots;
  }, [overlay, showEverything, layers.spots]);

  const selectedSpot = useMemo(() => {
    if (!selectedSpotId) return null;
    return mapSpots.find((s) => s.id === selectedSpotId) ?? layers.spots.find((s) => s.id === selectedSpotId)
      ?? (linkedSpot?.id === selectedSpotId ? linkedSpot : null);
  }, [selectedSpotId, mapSpots, layers.spots, linkedSpot]);
  // A spot link for a spot that isn't in the layers (someone's profile spot, say).
  useEffect(() => {
    if (!selectedSpotId || selectedSpot) return;
    const sb = getSupabase();
    sb?.from("spots").select("*").eq("id", selectedSpotId).maybeSingle().then(({ data }) => {
      if (data) setLinkedSpot(data as Spot);
    });
  }, [selectedSpotId, selectedSpot]);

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
      .filter((s) => s.kind === "road" && spotRoads[s.id] === null && !loadedScores.current.has(s.id))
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
    const sb = getSupabase();
    const { data } = sb ? await sb.from("road_scores").select(ROAD_SCORE_COLUMNS).eq("spot_id", id).maybeSingle() : { data: null };
    setRoadScores((m) => {
      const next = { ...m };
      if (data) next[id] = data as RoadScore;
      else delete next[id];
      return next;
    });
  }, []);

  // When a page's spots arrive, show them all.
  const overlayKey = overlay ? `${overlay.title}:${overlay.spots.map((s) => s.id).join(",")}` : "";
  useEffect(() => {
    if (!overlay || !overlay.spots.length) return;
    const b = spotsBbox(overlay.spots);
    if (b) setFocus({ bbox: b[0] === b[2] ? [b[0] - 0.02, b[1] - 0.02, b[2] + 0.02, b[3] + 0.02] : b, key: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayKey]);

  const selectRoad = useCallback(async (id: string, given?: RoadOnMap) => {
    let r: RoadOnMap | undefined = given ?? byId.get(id);
    if (r?.light && r.cell) {
      // Zoomed-out roads are light; load the full square to open one.
      const full = await loadCell(r.cell).catch(() => null);
      if (full) {
        setCellRoads((m) => ({ ...m, [r!.cell!]: full }));
        r = full.find((x) => x.id === id) ?? r;
      }
    }
    if (!r) return;
    if (given && !given.light) {
      const key = roadCell(given);
      setCellRoads((m) => (m[key]?.some((x) => x.id === id) ? m : { ...m, [key]: [...(m[key] ?? []), given] }));
    }
    setSelectedId(id);
    setSelectedSpotId(null);
    setFocus({ bbox: r.bbox, key: Date.now() });
    if (window.location.pathname !== `/road/${id}`) {
      if (window.location.pathname === "/" || window.location.pathname.startsWith("/road/")) {
        window.history.pushState(null, "", `/road/${id}`);
      } else {
        router.push(`/road/${id}`);
      }
    }
    setSheet("half");
  }, [byId, router]);

  const closeRoad = useCallback(() => {
    setSelectedId(null);
    if (window.location.pathname !== "/") window.history.pushState(null, "", "/");
    setSheet((s) => (s === "half" || s === "full" ? "half" : s));
  }, []);

  // "All roads" on a road or spot (11.56): close it and fly back out, to the
  // area around your location if one is set (the same view the app opens at),
  // or to the whole mainland. The list follows the new view.
  const showAllRoads = useCallback(() => {
    setSelectedId(null);
    setSelectedSpotId(null);
    setHoverId(null);
    if (window.location.pathname !== "/" || window.location.search.includes("spot=")) window.history.pushState(null, "", "/");
    setSheet((s) => (s === "half" || s === "full" ? "half" : s));
    const ll = myLocationLatest.current;
    setFocus({ bbox: ll ? localView(ll) : US_BBOX, key: Date.now(), fly: true });
  }, []);

  // The logo tapped on the map (11.46): a soft refresh back to the starting view.
  useEffect(() => {
    const onHome = () => {
      setSelectedId(null);
      setSelectedSpotId(null);
      setHoverId(null);
      if (window.location.search) window.history.pushState(null, "", "/");
      setSheet(isSheet ? "closed" : "half");
      if (region) setFocus({ bbox: region.bbox, key: Date.now() });
    };
    window.addEventListener("sl-home", onHome);
    return () => window.removeEventListener("sl-home", onHome);
  }, [isSheet, region]);

  const doFocusSpot = useCallback((id: string) => {
    setSelectedSpotId(id);
    setFocusSpotState({ id, key: Date.now() });
    const path = window.location.pathname;
    if (path === "/" || path.startsWith("/road/")) {
      // On the home map a spot opens like a road: details in the panel.
      setSelectedId(null);
      if (new URLSearchParams(window.location.search).get("spot") !== id) window.history.pushState(null, "", `/?spot=${id}`);
      setSheet("half");
    } else {
      // On a page, its card is highlighted; keep the map in view.
      setSheet((s) => (s === "full" || s === "closed" ? "half" : s));
    }
  }, []);
  const closeSpot = useCallback(() => {
    setSelectedSpotId(null);
    if (window.location.pathname === "/" && window.location.search.includes("spot=")) window.history.pushState(null, "", "/");
  }, []);

  const setPick = useCallback((state: PickState | null, handlers?: PickHandlers) => {
    pickHandlers.current = handlers ?? null;
    setPickState((prev) => {
      if (!state || !prev) return state;
      const same = prev.mode === state.mode && prev.pin === state.pin && prev.segment === state.segment
        && prev.vertices === state.vertices && prev.selectedRoadId === state.selectedRoadId;
      return same ? prev : state;
    });
  }, []);

  const startAdding = useCallback((kind: SpotKind) => {
    setAddOpen(false);
    if (!user || !profile) {
      rememberReturn("/");
      router.push(user ? "/me" : "/signin");
      return;
    }
    setAdding(kind);
    setSheet("half");
  }, [user, profile, router]);

  async function added(id: string) {
    setAdding(null);
    layers.save({ ...layers.saved, mine: true });
    await layers.reload();
    setSheet(home ? "closed" : "half");
    setFocusSpotState({ id, key: Date.now() });
  }

  useEffect(() => {
    const t = setInterval(() => setHuTick((n) => n + 1), 120000);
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
  }, [bounds, huTick]);

  function startHeadsUp() {
    setAddOpen(false);
    if (!user || !profile) {
      rememberReturn("/");
      router.push(user ? "/me" : "/signin");
      return;
    }
    setHuSelected(null);
    setHuPlace("tap");
    // A pin marks the spot; tapping again moves it until it's posted.
    const handlers = {
      onPickPoint: (ll: [number, number]) => {
        setHuPlace(ll);
        setPick({ mode: "point", pin: ll, segment: null, vertices: [], selectedRoadId: null }, handlers);
      },
      onPickRoad: () => {},
      onTraceRoad: () => {},
    };
    setPick({ mode: "point", pin: null, segment: null, vertices: [], selectedRoadId: null }, handlers);
  }

  const centerAfterLocate = useRef(false);
  const [settingLoc, setSettingLoc] = useState(false);
  /** Where the map was last centered on you, so a fresh fix at the same spot doesn't move it again. */
  const centeredOn = useRef<LL | null>(null);
  /** The round button on the map: find me, center there, north up. It centers on
   *  the last fix right away, then always asks the phone again (11.71): you may
   *  have driven somewhere since, and the old fix would keep you where you left. */
  function locateAndCenter() {
    if (myLocation && locSource === "gps") {
      centeredOn.current = myLocation;
      setFocus({ bbox: aroundMe(myLocation), key: Date.now() });
    } else {
      centeredOn.current = null;
    }
    centerAfterLocate.current = true;
    locateMe();
  }

  const startSettingLocation = useCallback(() => {
    setSettingLoc(true);
    setSheet((st) => (st === "full" || st === "half" ? (home ? "closed" : "peek") : st));
    setPick(
      { mode: "point", pin: null, segment: null, vertices: [], selectedRoadId: null },
      {
        onPickPoint: (ll) => {
          setMyLocation(ll);
          setLocSource("set");
          setSettingLoc(false);
          setPick(null);
        },
        onPickRoad: () => {},
        onTraceRoad: () => {},
      },
    );
  }, [home, setPick]);

  const locateMe = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationError("This browser can't share a location.");
      return;
    }
    setLocating(true);
    setLocationError(null);
    const got = (pos: GeolocationPosition) => {
      setLocating(false);
      // Kept in this page's memory only. Never sent anywhere or saved.
      const ll: LL = [pos.coords.longitude, pos.coords.latitude];
      setMyLocation(ll);
      setLocSource("gps");
      if (centerAfterLocate.current) {
        centerAfterLocate.current = false;
        const was = centeredOn.current;
        centeredOn.current = null;
        if (!was || metersApart(was, ll) > 100) setFocus({ bbox: aroundMe(ll), key: Date.now() });
      }
    };
    const failed = () => {
      setLocating(false);
      centerAfterLocate.current = false;
      setLocationError("Couldn't get your location. Check that location is allowed for this site, or set one on the map.");
    };
    // A fresh fix (11.71): a saved one can be from before a drive. If GPS is slow,
    // settle for the phone's rough location from the last minute.
    navigator.geolocation.getCurrentPosition(
      got,
      (err) => {
        if (err.code === err.PERMISSION_DENIED) return failed();
        navigator.geolocation.getCurrentPosition(got, failed, { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  }, []);

  // Coming back to the app with your location on: update the dot and distances
  // quietly (the map stays where it is), so they don't stay where you were.
  useEffect(() => {
    if (!navigator.geolocation) return;
    const onShow = () => {
      if (document.visibilityState !== "visible" || locSourceRef.current !== "gps") return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (locSourceRef.current !== "gps") return;
          setMyLocation([pos.coords.longitude, pos.coords.latitude]);
        },
        () => {},
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 30000 },
      );
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, []);

  // Opening the app on the home map (11.55): center on you. The first time the
  // phone asks for permission right away; after that it happens without asking
  // when it's allowed, and never again if you said no. Links to a road, spot or
  // page keep their own view. The location stays in this page's memory only; the
  // only thing saved is that we already asked.
  const openedHome = useRef(home);
  useEffect(() => {
    // The router's path, not window.location: arriving from another page, the
    // address bar updates just after this runs.
    if (!openedHome.current || window.location.search.includes("spot=") || !navigator.geolocation) return;
    const ASKED = "sl-asked-location";
    let live = true;
    const go = () => navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Something else took over the map meanwhile (a link, a search): leave it.
        if (!live || window.location.pathname !== "/" || window.location.search.includes("spot=") || locSourceRef.current) return;
        const ll: LL = [pos.coords.longitude, pos.coords.latitude];
        setMyLocation(ll);
        setLocSource("gps");
        setFocus({ bbox: localView(ll), key: Date.now(), fly: true });
      },
      () => {},
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 },
    );
    const ask = () => {
      try {
        if (localStorage.getItem(ASKED) === "1") return;
        localStorage.setItem(ASKED, "1");
      } catch {
        // Storage blocked: ask (the phone remembers a yes or no itself).
      }
      go();
    };
    if (navigator.permissions?.query) {
      navigator.permissions.query({ name: "geolocation" })
        .then((p) => live && (p.state === "granted" ? go() : p.state === "prompt" ? ask() : undefined))
        .catch(ask);
    } else {
      ask();
    }
    return () => {
      live = false;
    };
  }, []);

  // Room the sheet takes at the bottom, so fitted views stay visible.
  const [vh, setVh] = useState(800);
  useEffect(() => {
    const u = () => setVh(window.innerHeight);
    u();
    window.addEventListener("resize", u);
    return () => window.removeEventListener("resize", u);
  }, []);
  const panelOpen = adding ? "half" : sheet;

  // Phones: slide the sheet to its new height instead of growing it frame by frame (13.2).
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    if (!isSheet) {
      release(el);
      sheetH.current = null;
      return;
    }
    const from = dragFrom.current ?? (el.getAnimations().length ? shownHeight(el) : sheetH.current);
    dragFrom.current = null;
    sheetH.current = slideTo(el, from);
  }, [isSheet, panelOpen, settle]);
  const shellH = vh - 52;
  const bottomInset = !isSheet ? 0 : panelOpen === "half" ? Math.round(shellH * HALF) : panelOpen === "peek" ? PEEK : 0;

  // The pages' view of the map. Built again only when something in it changes
  // (13.23), so a render of the shell for its own reasons (the sheet, the panel)
  // doesn't re-render every page on the map. Hover has its own context.
  const clearMyLocation = useCallback(() => { setMyLocation(null); setLocSource(null); setPlaceName(null); }, []);
  const goToPlace = useCallback(({ name, point, bbox }: { name: string; point: LL | null; bbox: Bounds }) => {
    if (point) {
      setMyLocation(point);
      setLocSource("place");
      setPlaceName(name);
    } else if (locSource === "place") {
      setMyLocation(null);
      setLocSource(null);
      setPlaceName(null);
    }
    setFocus({ bbox, key: Date.now() });
  }, [locSource]);
  const addRoad = useCallback((r: RoadOnMap) => selectRoad(r.id, r), [selectRoad]);
  const spotRoad = useCallback((id: string) => spotRoads[id] ?? null, [spotRoads]);
  const roadScore = useCallback((id: string) => roadScores[id] ?? null, [roadScores]);
  const fitTo = useCallback((b: Bounds) => setFocus({ bbox: b, key: Date.now() }), []);
  const extendRoad = useCallback<RoadExtender>(
    (line, atEnd) => (extendRef.current ? extendRef.current(line, atEnd) : Promise.resolve(null)),
    [],
  );
  const shownPlace = locSource === "place" ? placeName : null;
  const stretchModel = index?.stretch ?? null;
  const ctx = useMemo((): Shell => ({
    region, roads, byId, loadError,
    filters, setFilters, showRoads, setShowRoads,
    layers: layers.saved, saveLayers: layers.save, spotGroups: layers.groups, signedIn: layers.signedIn, reloadSpots: layers.reload,
    items, roadCount: roadList.length, spotCount: spotList.length,
    origin, originName, usingMyLocation: !!myLocation, locating, locationError, locateMe,
    clearMyLocation, bounds, placeName: shownPlace, goToPlace,
    satellite, setSatellite, mapStyle, setMapStyle,
    settingLocation: settingLoc, startSettingLocation, addRoad,
    selectedId, selectRoad, closeRoad, showAllRoads, backTo, setBackTo, setHoverId,
    overlay, setOverlay, focusSpot: doFocusSpot, selectedSpotId, selectedSpot, closeSpot,
    spotRoad, stretchModel, roadScore, reloadRoadScore, fitTo,
    setPick, startAdding, extendRoad,
    sheet, setSheet, setPanelWide, isSheet,
  }), [
    region, roads, byId, loadError, filters, showRoads,
    layers.saved, layers.save, layers.groups, layers.signedIn, layers.reload,
    items, roadList.length, spotList.length,
    origin, originName, myLocation, locating, locationError, locateMe,
    clearMyLocation, bounds, shownPlace, goToPlace,
    satellite, mapStyle, setMapStyle, settingLoc, startSettingLocation, addRoad,
    selectedId, selectRoad, closeRoad, showAllRoads, backTo,
    overlay, doFocusSpot, selectedSpotId, selectedSpot, closeSpot,
    spotRoad, stretchModel, roadScore, reloadRoadScore, fitTo,
    setPick, startAdding, extendRoad, sheet, isSheet,
  ]);

  // The phone road cards, only when there are roads to show (else the buttons sit at the bottom).
  // Home map, before the scripts know the screen: the cards are in the page and CSS shows them only on phones.
  const phoneOrUnknown = isSheet || !mounted;
  const showCards = phoneOrUnknown && home && !adding && (sheet === "closed" || sheet === "peek") && items.length > 0;
  const sheetClass = isSheet ? ` sheet-${panelOpen}` : "";
  const listChip = phoneOrUnknown && home && !adding && (
    <button type="button" className="map-chip list-chip" onClick={() => setSheet(sheet === "closed" || sheet === "peek" ? "full" : "closed")}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
      List
    </button>
  );
  const overlayChip = overlay && (
    <button type="button" className="map-chip" aria-pressed={showEverything} onClick={() => setShowEverything(!showEverything)}>
      {showEverything ? `Only ${overlay.title}` : "Show everything"}
    </button>
  );

  return (
    <MapShellContext.Provider value={ctx}>
    <MapHoverContext.Provider value={hoverId}>
      <div className={`shell${panelWide ? " wide" : ""}${isSheet ? " is-sheet" : ""}${mounted || !home ? "" : ` ${pre.pre}`}`}>
        <section
          ref={panelRef}
          className={`shell-panel${sheetClass}`}
          aria-label="Page"
          // A closed sheet is out of sight; screen readers and Tab skip it too (11.82).
          inert={isSheet && panelOpen === "closed"}
        >
          {isSheet && panelOpen !== "closed" && (
            <SheetGrip
              state={panelOpen}
              title={adding ? "Adding a spot" : overlay?.title ?? null}
              canClose={home && !adding}
              panel={panelRef}
              onSnap={(st, fromPx) => {
                if (fromPx !== undefined) {
                  // After a drag: slide on from where the finger let go, even if it lands where it started.
                  dragFrom.current = fromPx;
                  setSettle((n) => n + 1);
                }
                if (adding && st === "closed") return;
                if (leavesOnMinimize && (st === "peek" || st === "closed")) {
                  // Account, group and profile pages: swiping down goes back to the home map.
                  setSheet("closed");
                  router.push("/");
                  return;
                }
                if (selectedId && (st === "peek" || st === "closed")) {
                  // Back to all roads, keeping the same map view.
                  setSelectedId(null);
                  setHoverId(null);
                  if (window.location.pathname !== "/") window.history.pushState(null, "", "/");
                  setSheet("closed");
                  return;
                }
                setSheet(st);
              }}
            />
          )}
          <div className="shell-scroll">
            {adding ? (
              <div className="panel-pad">
                <SpotEditor initialKind={adding} initialBbox={bounds} onSaved={added} onCancel={() => { setAdding(null); setSheet(home ? "closed" : "half"); }} />
              </div>
            ) : (
              children
            )}
          </div>
        </section>
        <div className="shell-map">
          {loadError && <p className="load-error">{loadError}</p>}
          {region && (
            <MapView
              roads={mapRoads}
              scoreKey={scoreKey}
              regionBbox={region.bbox}
              selectedId={selectedId}
              hoverId={hoverId}
              satellite={satellite}
              theme={mapStyle}
              focus={focus}
              myLocation={myLocation}
              layoutKey={`${isSheet}-${panelOpen}-${panelWide}`}
              phone={isSheet}
              spots={mapSpots}
              focusSpot={focusSpot}
              pick={pick}
              bottomInset={bottomInset}
              onPickPoint={(ll) => pickHandlers.current?.onPickPoint(ll)}
              onPickRoad={(id) => pickHandlers.current?.onPickRoad(id)}
              onTraceRoad={(t) => pickHandlers.current?.onTraceRoad(t)}
              extendRef={extendRef}
              onSelect={selectRoad}
              selectedSpotId={selectedSpotId}
              onSelectSpot={doFocusSpot}
              headsUps={headsUps}
              onSelectHeadsUp={(id) => { setHuSelected(id); setHuPlace(null); }}
              meId={user?.id ?? null}
              spotScore={spotScore}
              onHover={setHoverId}
              onBounds={setBounds}
            />
          )}
          <div className="map-top-left">
            {home && !adding && !pick && <PlaceSearch />}
            {listChip}
            {home && !adding && !pick && <RouteChip />}
            {home && !adding && !pick && <SundayLink as="chip" />}
            {overlayChip}
          </div>
          {/* The installed phone app's floating top (11.51); CSS shows one or the other. */}
          {isSheet && !adding && !pick && (
            <AppBar home={home}>
              {listChip}
              {home && <RouteChip />}
              {home && <SundayLink as="chip" />}
              {overlayChip}
            </AppBar>
          )}
          {pick && (
            <p className="pick-hint" aria-hidden="true">
              {huPlace === "tap" ? "Tap where it is on the map" : Array.isArray(huPlace) ? "Tap again to move it" : !adding && pick.mode === "point" ? "Tap the map to set your location" : pick.mode === "point" ? "Tap to place it" : pick.mode === "draw" ? "Tap along the road" : "Tap a road"}
            </p>
          )}
          {pick && !adding && (
            <button type="button" className="map-chip cancel-pick" onClick={() => { setSettingLoc(false); setHuPlace(null); setPick(null); }}>Cancel</button>
          )}
          {Array.isArray(huPlace) && (
            <HeadsUpForm
              at={huPlace}
              onDone={(posted) => {
                setHuPlace(null);
                setPick(null);
                if (posted) setHuTick((n) => n + 1);
              }}
            />
          )}
          {huSelected && !huPlace && (() => {
            const h = headsUps.find((x) => x.id === huSelected);
            return h ? (
              <HeadsUpCard
                headsUp={h}
                signedIn={!!user && !!profile}
                onClose={() => setHuSelected(null)}
                onChanged={() => { setHuSelected(null); setHuTick((n) => n + 1); }}
              />
            ) : null;
          })()}
          {showCards && <ItemCards items={items.slice(0, 15)} scoreKey={scoreKey} units={region?.units ?? "imperial"} />}
          {!adding && !pick && (
            <div className={`map-actions${addOpen ? " open" : ""}${showCards ? " above-cards" : ""}`}>
              {addOpen && (
                <div className="add-choices" role="group" aria-label="Add a spot">
                  <button type="button" className="add-choice" onClick={() => startAdding("road")}>
                    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                      <path d="M8 21l2-18M16 21l-2-18M12 5v2M12 11v2M12 17v2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                    Add a road
                  </button>
                  <button type="button" className="add-choice" onClick={() => startAdding("point")}>
                    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                      <path d="M12 21s-6-5.5-6-11a6 6 0 1 1 12 0c0 5.5-6 11-6 11z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                      <circle cx="12" cy="10" r="2.2" fill="currentColor" />
                    </svg>
                    Add a place
                  </button>
                  <button type="button" className="add-choice" onClick={startHeadsUp}>
                    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                      <path d="M12 3 2.5 20h19z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                      <path d="M12 10v4M12 16.5v.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                    Heads-up
                  </button>
                </div>
              )}
              <button type="button" className="locate-button" aria-label="Center the map on me" title="Center on me" onClick={locateAndCenter} disabled={locating}>
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                  <circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" strokeWidth="2" />
                  <circle cx="12" cy="12" r="2.5" fill={locSource === "gps" ? "#4aa3ff" : "currentColor"} />
                  <path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </button>
              <button type="button" className="add-toggle" aria-expanded={addOpen} aria-label={addOpen ? "Close" : "Add a road, a place, or a heads-up"} onClick={() => setAddOpen(!addOpen)}>
                <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          )}
          {!isSheet && showRoads && !overlay && (
            <div className="legend" aria-hidden="true">
              <span>{scoreKey === "overall" ? "Overall" : scoreKey === "scenic" ? "Scenic" : "Twisty"}</span>
              <span className="ramp" />
              <span className="ends"><span>35</span><span>80+</span></span>
            </div>
          )}
        </div>
      </div>
    </MapHoverContext.Provider>
    </MapShellContext.Provider>
  );
}
