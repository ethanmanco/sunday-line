"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import PlaceSearch from "./PlaceSearch";
import RouteChip from "./RouteChip";
import SundayLink from "./SundayLink";
import AppBar from "./AppBar";
import type { FocusRequest } from "./MapView";
import { useAuth } from "./AuthProvider";
import ItemCards from "./ItemCards";
import SheetGrip from "./SheetGrip";
import SpotEditor from "./spots/SpotEditor";
import { useSpotLayers } from "./SpotLayers";
import {
  type BackTo,
  MapHoverContext, MapShellContext, type ListItem, type LL, type MapShell as Shell, type PickHandlers, type PickState, type SheetState,
  type PageOverlay,
} from "@/lib/mapShell";
import { TRIPS_ON } from "@/lib/config";
import { applyFilters, badgeKey, DEFAULT_FILTERS, haversineMi, inView, lengthText, type Bounds, type Filters } from "@/lib/roads";
import { roadPath } from "@/lib/addedRoads";
import { addedRoads } from "@/lib/addedRoadsLoad";
import { spotsBbox, type RoadScore, type Spot, type SpotKind } from "@/lib/spots";
import { getSupabase } from "@/lib/supabase";
import { rememberAction, takeAction } from "@/lib/pendingAction";
import type { RoadExtender } from "@/lib/traceRoad";
import HeadsUpCard, { HeadsUpForm } from "./HeadsUpCard";
import type { HomeSeed } from "@/lib/serverData";
import { townLight, type SkyEvent } from "@/lib/sky";
import type { Nice } from "./useNiceWeekend";
import { isClose } from "@/lib/sundayLine";
import { loadPlaces } from "@/lib/places";
import pre from "./MapShell.module.css";
import { CAMERA_ZOOM, saveCameras, savedCameras, type CamerasOnRoute } from "@/lib/cameras";
import CameraButton from "./CameraButton";
import CameraCard from "./CameraCard";
import { DEFAULT_MAP_STYLE, OPEN_MAP_LOOK, saveMapStyle, savedMapStyle, saveSatellite, savedSatellite, showMapStyle, type MapTheme } from "@/lib/mapThemes";
import { MapLookButton, MapLookSheet } from "./MapLook";
import { loadFullCell, US_BBOX, type RoadOnMap } from "@/lib/roadData";
import { useHeadsUps } from "./shell/useHeadsUps";
import MapSkeleton from "./shell/MapSkeleton";
import { localView, useMyLocation } from "./shell/useMyLocation";
import RoadsOut from "./shell/RoadsOut";
import { useRoadData } from "./shell/useRoadData";
import { useSheetLayout } from "./shell/useSheetLayout";
import { useSheetDrag, useTouchSheetDrag } from "./shell/useSheetDrag";
import { farSet, type FarRoads } from "@/lib/farRoads";
import { mixSpots, spotScores, spotTraffic } from "@/lib/spotOrder";
import { HALF, reducedMotion, SHEET_MS } from "@/lib/sheetMotion";
import { useDriveEgg, useEggSay, useGlovebox, useSearchEgg } from "./shell/useEggs";
import GloveItems from "./shell/GloveItems";
import { useSpotScores } from "./shell/useSpotScores";

const loadMapView = () => import("./MapView");
// The map's code starts downloading with this file, not after the page has started up (plan 77).
if (typeof window !== "undefined") loadMapView().catch(() => {});
const MapView = dynamic(loadMapView, { ssr: false, loading: () => null });

/** What's in the sky tonight (plan 139). */
const Tonight = dynamic(() => import("./Tonight"), { ssr: false, loading: () => null });
const TonightIcon = dynamic(() => import("./Tonight").then((m) => m.SkyIcon), { ssr: false, loading: () => null });
/** How far out to look for a dark place with good roads, in miles, and how good. */
const DARK_MILES = 70;
const NEAR_MILES = 35;
const DARK_SCORE = 60;

/** How long the mouse rests on a road before its details load. */
const REST_MS = 150;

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
const NO_NIGHTS = {};
export default function MapShell({ children, seed, nights = NO_NIGHTS }: { children: React.ReactNode; seed?: HomeSeed | null; nights?: Record<string, string> }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, profile } = useAuth();
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [showRoads, setShowRoads] = useState(true);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  // Too far out for the license plate cameras to draw (plan 73).
  const [farOut, setFarOut] = useState(true);
  const onBounds = useCallback((b: Bounds, zoom: number) => {
    setBounds(b);
    setFarOut(zoom < CAMERA_ZOOM);
  }, []);
  // Heads-ups (11.39): the one tapped, and posting a new one.
  const [huSelected, setHuSelected] = useState<string | null>(null);
  // The license plate camera whose card is open (plan 131).
  const [cameraPicked, setCameraPicked] = useState<[number, number] | null>(null);
  // The rarest thing in the sky tonight (plan 139), or a good weekend for a drive (plan 141), and its card.
  const [sky, setSky] = useState<SkyEvent | Nice | null>(null);
  const [skyOpen, setSkyOpen] = useState(false);
  const [huPlace, setHuPlace] = useState<"tap" | [number, number] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  // Goes up with everything opened or closed. A road can take seconds to load;
  // if this changed meanwhile, the person has moved on and it doesn't open.
  const turn = useRef(0);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [satellite, setSatelliteState] = useState(false);
  const setSatellite = useCallback((on: boolean) => {
    setSatelliteState(on);
    saveSatellite(on);
    showMapStyle(styleNow.current, on);
  }, []);
  const [cameras, setCamerasState] = useState(false);
  const [routeCameras, setRouteCameras] = useState<CamerasOnRoute | null>(null);
  const setCameras = useCallback((on: boolean) => {
    setCamerasState(on);
    saveCameras(on);
    if (!on) setCameraPicked(null);
  }, []);
  // The Map look sheet (plan 23): from the button on the map, the You menu, or Settings.
  const [lookOpen, setLookOpen] = useState(false);
  const closeLook = useCallback(() => setLookOpen(false), []);
  useEffect(() => {
    const open = () => setLookOpen(true);
    window.addEventListener(OPEN_MAP_LOOK, open);
    return () => window.removeEventListener(OPEN_MAP_LOOK, open);
  }, []);
  // The map style (11.63): Dusk unless this device picked another.
  const [mapStyle, setMapStyleState] = useState<MapTheme>(DEFAULT_MAP_STYLE);
  const styleNow = useRef<MapTheme>(DEFAULT_MAP_STYLE);
  styleNow.current = mapStyle;
  useEffect(() => {
    const t = savedMapStyle();
    const sat = savedSatellite();
    setMapStyleState(t);
    setSatelliteState(sat);
    setCamerasState(savedCameras());
    showMapStyle(t, sat);
  }, []);
  const setMapStyle = useCallback((t: MapTheme) => {
    setMapStyleState(t);
    saveMapStyle(t);
    showMapStyle(t, false);
  }, []);
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [focusSpot, setFocusSpotState] = useState<{ id: string; key: number } | null>(null);
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);
  // A spot opened from a link that isn't in the current layers.
  const [linkedSpot, setLinkedSpot] = useState<Spot | null>(null);
  const [overlay, setOverlay] = useState<PageOverlay | null>(null);
  const [showEverything, setShowEverything] = useState(false);
  const [pick, setPickState] = useState<PickState | null>(null);
  const pickHandlers = useRef<PickHandlers | null>(null);
  const extendRef = useRef<RoadExtender | null>(null);
  const driveRef = useRef<((coords: [number, number][], done: () => void, below?: number) => () => void) | null>(null);
  const [adding, setAdding] = useState<SpotKind | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  // Escape closes the + menu.
  useEffect(() => {
    if (!addOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setAddOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [addOpen]);
  const [sheet, setSheet] = useState<SheetState>("closed");
  const [backTo, setBackTo] = useState<BackTo | null>(null);
  const [panelWide, setPanelWide] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const panelOpen = adding ? "half" : sheet;
  const { isSheet, mounted, bottomInset, settleFrom, desk } = useSheetLayout(panelRef, panelOpen);
  // Driver's roads people added are roads like any other (plan 134), and only spots where the view leaves them out.
  const [memberRoads, setMemberRoads] = useState<RoadOnMap[]>([]);
  useEffect(() => addedRoads.onAnswer(setMemberRoads), []);
  useEffect(() => {
    // As the map moves, so a load that failed is tried again.
    addedRoads.get();
  }, [bounds]);
  const asRoads = useMemo(
    () => new Set(showRoads ? memberRoads.filter((r) => inView(r, filters.view)).map((r) => r.added!.spot) : []),
    [memberRoads, showRoads, filters.view],
  );
  const layers = useSpotLayers(asRoads);
  // Roads left out of the usual lists load only for a view that can show them, or
  // while a road spot is added or changed (it can be on any road).
  const withOther = filters.view === "all" || filters.view === "scenic" || filters.view === "gravel" || (pick !== null && pick.mode !== "point");
  const { index, loadError, missing: roadsMissing, retry: retryRoads, tries: roadTries, roads, byId, region, fullRoad, keepRoad } = useRoadData(seed, bounds, selectedIdRef, withOther, filters.view === "gravel" || filters.view === "bounties" ? filters.view : null, focus, memberRoads);

  const setPick = useCallback((state: PickState | null, handlers?: PickHandlers) => {
    pickHandlers.current = handlers ?? null;
    setPickState((prev) => {
      if (!state || !prev) return state;
      const same = prev.mode === state.mode && prev.pin === state.pin && prev.segment === state.segment
        && prev.vertices === state.vertices && prev.selectedRoadId === state.selectedRoadId;
      return same ? prev : state;
    });
  }, []);

  const home = pathname === "/";
  const {
    myLocation, myLocationLatest, locSource, originName, placeName, locating, locationError, settingLoc, setSettingLoc,
    locateMe, locateAndCenter, startSettingLocation, clearMyLocation, goToPlace,
    placing,
  } = useMyLocation({ home, setFocus, setPick, setSheet });
  const onRoad = pathname.startsWith("/road/");
  // Account pages sit in the map panel (11.42); on phones they open as a full sheet.
  const accountPage = /^\/(groups|people|about|notifications|messages|me|settings|admin\/stats)(\/|$)/.test(pathname);
  // Swiping these down leaves them for the home map, not a tucked-away strip:
  // account pages, a group's or a person's page, your spots, the day
  // route, and this Sunday's line. Not while a spot is being added or changed: that would lose it.
  const leavesOnMinimize = !pick && (accountPage || /^\/(g|u)\//.test(pathname) || ["/spots", "/route", "/sunday", "/trip"].includes(pathname));
  const lastPath = useRef<string | null>(null);
  useEffect(() => {
    // A selected spot belongs to the page it was picked on.
    // (Unless this is the way to it: from a road's page to /?spot=.)
    const toSpot = pathname === "/" && window.location.search.includes("spot=");
    if (lastPath.current !== null && lastPath.current !== pathname && !toSpot) setSelectedSpotId(null);
    lastPath.current = pathname;
    setShowEverything(false);
    setCameraPicked(null);
    setSkyOpen(false);
    if (!onRoad && !toSpot) {
      turn.current++;
      setSelectedId(null);
    }
    // Going anywhere but a road or the line itself ends the way back to it (12.2).
    if (!onRoad && pathname !== "/sunday") setBackTo(null);
    setAdding(null);
    setAddOpen(false);
  }, [pathname, onRoad]);

  useEffect(() => {
    // The messages inbox opens at half, with the map still showing (plan 40); a
    // conversation, and the other account pages, open full.
    if (isSheet && accountPage) setSheet(pathname === "/messages" ? "half" : "full");
  }, [pathname, isSheet, accountPage]);

  // One array until it really moves, so what the pages get stays the same between renders.
  const origin: LL = useMemo(
    () => myLocation ?? (bounds ? [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2] : null) ?? region?.home ?? [-98.5, 39.8],
    [myLocation, bounds, region],
  );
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
      // Yours or a group's, and in the list as a road already.
      .filter((spot) => !asRoads.has(spot.id))
      .map((spot) => ({ spot, distance: haversineMi(origin, [spot.lng, spot.lat]) }))
      .filter((x) => (filters.maxMiles === null || x.distance <= filters.maxMiles) && (!filters.inView || !bounds || spotIn(x.spot, bounds)))
      .sort((a, b) => a.distance - b.distance);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers.spots, asRoads, filters.maxMiles, filters.inView, bounds, region, myLocation]);
  // Distance only counts with a "within N miles" filter, so only then does a
  // new map center (when you haven't set a location) filter the map again.
  const originKey = filters.maxMiles === null ? null : origin.join(",");
  const mapRoads = useMemo(() => {
    if (!region) return [];
    if ((!showRoads || (overlay && !showEverything)) && pick?.mode !== "road") return [];
    const shown = applyFilters(roads, { ...filters, inView: false }, origin, null);
    const sel = selectedId ? byId.get(selectedId) : null;
    if (sel && !shown.some((r) => r.id === sel.id)) shown.push(sel);
    return shown;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roads, filters.view, filters.maxMiles, filters.minMiles, region, originKey, selectedId, showRoads, overlay, showEverything, pick?.mode]);

  // Every road when zoomed out (plan 86). Its tiles can't measure "within N miles", so that filter hides them.
  const farView = showRoads && (!overlay || showEverything) && filters.maxMiles === null ? farSet(filters.view) : null;
  const farRoads = useMemo((): FarRoads | null => (farView ? { set: farView, minMiles: filters.minMiles } : null), [farView, filters.minMiles]);

  const mapSpots = useMemo(() => {
    if (overlay && !showEverything) return overlay.spots;
    if (overlay) {
      const ids = new Set(overlay.spots.map((s) => s.id));
      return [...overlay.spots, ...layers.spots.filter((s) => !ids.has(s.id))];
    }
    // A spot opened from search or a link shows even with its layer off.
    if (linkedSpot && linkedSpot.id === selectedSpotId && !layers.spots.some((s) => s.id === linkedSpot.id)) return [...layers.spots, linkedSpot];
    return layers.spots;
  }, [overlay, showEverything, layers.spots, linkedSpot, selectedSpotId]);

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

  const { know, spotScore, spotRoad, findRoad, roadScore, reloadRoadScore } = useSpotScores(mapSpots, selectedSpot, bounds, Boolean(overlay) && !showEverything);

  // Roads people added sit among the scored roads, by their own scores (plan 129).
  const stretchModel = index?.stretch ?? null;
  const items = useMemo((): ListItem[] => mixSpots(
    roadList.map((road) => ({ kind: "road", road, distance: haversineMi(origin, road.start) })),
    spotList.map((x) => ({ kind: "spot", spot: x.spot, distance: x.distance })),
    filters,
    (s) => spotScores(s, spotRoad(s.id), roadScore(s.id), stretchModel),
    (s) => spotTraffic(spotRoad(s.id), roadScore(s.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [roadList, spotList, filters.sort, filters.view, myLocation, region, spotRoad, roadScore, stretchModel]);

  // When a page's spots arrive, show them all.
  const overlayKey = overlay ? `${overlay.title}:${overlay.spots.map((s) => s.id).sort().join(",")}:${overlay.line?.length ? [overlay.line[0], overlay.line[overlay.line.length - 1]].flat().map((v) => v.toFixed(1)).join() : ""}` : "";
  useEffect(() => {
    if (!overlay || !(overlay.spots.length || overlay.line?.length)) return;
    const roads = spotsBbox(overlay.spots);
    // A trip shows from end to end, not only its roads.
    const all = [...(overlay.line ?? []), ...(roads ? [[roads[0], roads[1]], [roads[2], roads[3]]] : [])];
    const lon = all.map((p) => p[0]), lat = all.map((p) => p[1]);
    const b: Bounds | null = overlay.line?.length ? [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)] : roads;
    if (b) setFocus({ bbox: b[0] === b[2] ? [b[0] - 0.02, b[1] - 0.02, b[2] + 0.02, b[3] + 0.02] : b, key: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayKey]);

  const openRoad = useCallback((id: string, r: RoadOnMap) => {
    turn.current++;
    setSelectedId(id);
    setSelectedSpotId(null);
    setFocus({ bbox: r.bbox, key: Date.now() });
    const path = roadPath(r);
    if (window.location.pathname + (r.added ? window.location.search : "") !== path) {
      if (window.location.pathname === "/" || window.location.pathname.startsWith("/road/")) {
        window.history.pushState(null, "", path);
      } else {
        router.push(path);
      }
    }
    setSheet("half");
  }, [router]);
  // The open road whose details didn't load.
  const [halfRoad, setHalfRoad] = useState<string | null>(null);
  const selectRoad = useCallback(async (id: string, cell?: string) => {
    turn.current++;
    setHalfRoad(null);
    // The map has its name, scores and whole line: it opens at once, and the
    // facts below the scores come with its full square (plan 67).
    const here = byId.get(id);
    const now = Boolean(here?.light && here.whole);
    if (here && now) openRoad(id, here);
    const mine = turn.current;
    const r = await fullRoad(id, cell);
    if (!r || turn.current !== mine) return;
    if (!now) openRoad(id, r);
    else if (r.light) setHalfRoad(id);
  }, [byId, fullRoad, openRoad]);
  /** Opens a road someone else loaded (a link's page, a search), at once. */
  const addRoad = useCallback((r: RoadOnMap) => {
    keepRoad(r);
    openRoad(r.id, r);
  }, [keepRoad, openRoad]);

  // Desktop: resting the mouse on a road, on the map or in the list, gets its
  // details ready, so they're there at the click (plan 68). The last few squares are kept.
  useEffect(() => {
    const r = !isSheet && hoverId ? byId.get(hoverId) : null;
    if (!r?.light || !r.cell) return;
    const cell = r.cell;
    const t = setTimeout(() => loadFullCell(cell).catch(() => {}), REST_MS);
    return () => clearTimeout(t);
    // Only a new road starts it, not roads arriving.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoverId, isSheet]);

  const closeRoad = useCallback(() => {
    turn.current++;
    setSelectedId(null);
    if (window.location.pathname !== "/" || window.location.search.includes("spot=")) window.history.pushState(null, "", "/");
    setSheet((s) => (s === "half" || s === "full" ? "half" : s));
  }, []);

  // "All roads" on a road or spot (11.56): close it and zoom out a little around
  // it (the area around it, the same size as the view the app opens at), so a
  // road found far away stays where you were looking. "Center on me" goes home.
  // With nothing open: the area around your location, or the whole mainland.
  // The list follows the new view.
  const showAllRoads = useCallback(() => {
    const road = selectedId ? byId.get(selectedId) : null;
    const around: [number, number] | null = road
      ? [(road.bbox[0] + road.bbox[2]) / 2, (road.bbox[1] + road.bbox[3]) / 2]
      : selectedSpot ? [selectedSpot.lng, selectedSpot.lat] : null;
    turn.current++;
    setSelectedId(null);
    setSelectedSpotId(null);
    setHoverId(null);
    if (window.location.pathname !== "/" || window.location.search.includes("spot=")) window.history.pushState(null, "", "/");
    setSheet((s) => (s === "half" || s === "full" ? "half" : s));
    if (around) {
      const v = localView(around);
      // A long road stays whole in view.
      const bbox: Bounds = road
        ? [Math.min(v[0], road.bbox[0]), Math.min(v[1], road.bbox[1]), Math.max(v[2], road.bbox[2]), Math.max(v[3], road.bbox[3])]
        : v;
      setFocus({ bbox, key: Date.now(), fly: true });
      return;
    }
    const ll = myLocationLatest.current;
    setFocus({ bbox: ll ? localView(ll) : US_BBOX, key: Date.now(), fly: true });
  }, [myLocationLatest, selectedId, byId, selectedSpot]);

  // The logo tapped on the map (11.46): a soft refresh back to the starting view.
  useEffect(() => {
    const onHome = () => {
      turn.current++;
      setSelectedId(null);
      setSelectedSpotId(null);
      setHoverId(null);
      if (window.location.search) window.history.pushState(null, "", "/");
      setSheet(isSheet ? "closed" : "half");
      if (region) setFocus({ bbox: region.bbox, key: Date.now(), start: true });
    };
    window.addEventListener("sl-home", onHome);
    return () => window.removeEventListener("sl-home", onHome);
  }, [isSheet, region]);

  const doFocusSpot = useCallback((id: string) => {
    turn.current++;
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
  const showKeptSpot = useCallback((spot: Spot, road: RoadOnMap | null, score: RoadScore | null) => {
    know(spot, road, score);
    setLinkedSpot(spot);
    doFocusSpot(spot.id);
  }, [know, doFocusSpot]);
  // One people added opens as the road it is, from its link, search, or its mark on the map (plan 134).
  useEffect(() => {
    if (!home || !selectedSpotId) return;
    const r = memberRoads.find((x) => x.added?.spot === selectedSpotId);
    if (r) openRoad(r.id, r);
  }, [home, selectedSpotId, memberRoads, openRoad]);
  const closeSpot = useCallback(() => {
    setSelectedSpotId(null);
    if (window.location.pathname === "/" && window.location.search.includes("spot=")) window.history.pushState(null, "", "/");
  }, []);

  const startAdding = useCallback((kind: SpotKind) => {
    setAddOpen(false);
    if (!user || !profile) {
      rememberAction({ kind: "add", what: kind === "road" ? "road" : "point" }, "/");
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

  const { headsUps, refresh: refreshHeadsUps } = useHeadsUps(bounds);
  function startHeadsUp() {
    setAddOpen(false);
    if (!user || !profile) {
      rememberAction({ kind: "add", what: "headsup" }, "/");
      router.push(user ? "/me" : "/signin");
      return;
    }
    setHuSelected(null);
    setCameraPicked(null);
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

  // Tapped one of the + choices before signing in: back on the map, start it (15.1).
  useEffect(() => {
    if (!home || !user || !profile) return;
    const a = takeAction("add");
    if (!a) return;
    if (a.what === "headsup") startHeadsUp();
    else startAdding(a.what);
    // Once, when the signed-in member lands back on the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home, user, profile]);

  // The pages' view of the map. Built again only when something in it changes
  // (13.23), so a render of the shell for its own reasons (the sheet, the panel)
  // doesn't re-render every page on the map. Hover has its own context.
  const fitTo = useCallback((b: Bounds) => setFocus({ bbox: b, key: Date.now() }), []);
  const extendRoad = useCallback<RoadExtender>(
    (line, atEnd) => (extendRef.current ? extendRef.current(line, atEnd) : Promise.resolve(null)),
    [],
  );
  const ctx = useMemo((): Shell => ({
    region, roads, byId, loadError, roadsMissing, retryRoads,
    filters, setFilters, showRoads, setShowRoads,
    layers: layers.saved, saveLayers: layers.save, spotGroups: layers.groups, signedIn: layers.signedIn, reloadSpots: layers.reload,
    items, roadCount: roadList.length, spotCount: spotList.length,
    origin, originName, usingMyLocation: !!myLocation, locating, locationError, locateMe,
    clearMyLocation, bounds, placeName, goToPlace,
    satellite, setSatellite, cameras, setCameras, setRouteCameras, mapStyle, setMapStyle,
    settingLocation: settingLoc, startSettingLocation, addRoad,
    selectedId, selectRoad, halfRoad, closeRoad, showAllRoads, backTo, setBackTo, setHoverId,
    overlay, setOverlay, publicSpots: layers.publicSpots, focusSpot: doFocusSpot, showKeptSpot, selectedSpotId, selectedSpot, closeSpot,
    spotRoad, findRoad, stretchModel, roadScore, reloadRoadScore, fitTo,
    setPick, startAdding, extendRoad,
    sheet, setSheet, setPanelWide, isSheet,
  }), [
    region, roads, byId, loadError, roadsMissing, retryRoads, filters, showRoads,
    layers.saved, layers.save, layers.groups, layers.signedIn, layers.reload,
    items, roadList.length, spotList.length,
    origin, originName, myLocation, locating, locationError, locateMe,
    clearMyLocation, bounds, placeName, goToPlace,
    satellite, setSatellite, cameras, setCameras, mapStyle, setMapStyle, settingLoc, startSettingLocation, addRoad,
    selectedId, selectRoad, halfRoad, closeRoad, showAllRoads, backTo,
    overlay, layers.publicSpots, doFocusSpot, showKeptSpot, selectedSpotId, selectedSpot, closeSpot,
    spotRoad, findRoad, stretchModel, roadScore, reloadRoadScore, fitTo,
    setPick, startAdding, extendRoad, sheet, isSheet,
  ]);

  // The phone road cards, only when there are roads to show (else the buttons sit at the bottom).
  // Home map, before the scripts know the screen: the cards are in the page and CSS shows them only on phones.
  const phoneOrUnknown = isSheet || !mounted;
  // Close the sheet, and only then change what's in it (plan 128): changing pages while it
  // slid away showed the road list on its way down and made the slide stutter. Not if
  // something else was opened meanwhile.
  const sheetNow = useRef(sheet);
  useEffect(() => {
    sheetNow.current = sheet;
  }, [sheet]);
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null);
  function slideAwayThen(go: () => void) {
    setSheet("closed");
    if (leaving.current) clearTimeout(leaving.current);
    if (!isSheet || reducedMotion()) {
      go();
      return;
    }
    // A road tapped meanwhile takes a turn of its own, maybe before its page opens.
    const from = window.location.href, mine = turn.current;
    leaving.current = setTimeout(() => {
      leaving.current = null;
      if (window.location.href === from && turn.current === mine && sheetNow.current === "closed") go();
    }, SHEET_MS);
  }
  // Back to the map with all roads (plan 27): a road or spot swiped away, or the
  // map tapped beside it. The view stays where it is; the pills come back.
  function backToMap() {
    turn.current++;
    slideAwayThen(showMap);
  }
  function showMap() {
    turn.current++;
    setSelectedId(null);
    setSelectedSpotId(null);
    setHoverId(null);
    const path = window.location.pathname;
    if (path !== "/" || window.location.search.includes("spot=")) window.history.pushState(null, "", "/");
  }
  function onSheetSnap(st: SheetState, fromPx?: number) {
    if (fromPx !== undefined) settleFrom(fromPx);
    if (adding && st === "closed") return;
    if (leavesOnMinimize && (st === "peek" || st === "closed")) {
      // Swiping these pages down goes back to the home map.
      slideAwayThen(() => router.push("/"));
      return;
    }
    if ((selectedId || selectedSpotId) && (st === "peek" || st === "closed")) {
      backToMap();
      return;
    }
    setSheet(st);
  }
  // Phones (plan 27): the whole sheet drags, not just its handle. Pulling down
  // where the page is scrolled to the top shrinks it; pushing up grows it until full.
  const sheetDrag = useSheetDrag({ state: panelOpen, canClose: home && !adding, panel: panelRef, onSnap: onSheetSnap });
  useTouchSheetDrag(panelRef, sheetDrag, isSheet && !adding && panelOpen !== "closed", {
    down: true,
    up: () => sheetDrag.state() !== "full",
  });
  // A tap on the map beside the sheet: a road or spot goes back to the map; the list closes.
  function tapMap() {
    if (adding || pick) return;
    if (huSelected) {
      setHuSelected(null);
      return;
    }
    if (cameraPicked) return; // This tap closed its card.
    if (skyOpen) return setSkyOpen(false);
    if (selectedId || selectedSpotId) {
      backToMap();
      return;
    }
    // A tap on empty map puts out the lit card (plan 55): the way out of it on a phone.
    if (hoverId) setHoverId(null);
    if (home && (sheet === "half" || sheet === "full")) setSheet("closed");
  }

  // Easter eggs (plan 28, lib/eggs.ts).
  const egg = useEggSay();
  const [golden, setGolden] = useState(false);
  useDriveEgg(async (id) => {
    const r = await fullRoad(id);
    if (!r || !driveRef.current) return;
    // The map has to show: a full sheet drops to half, and the road fits above it.
    if (isSheet && panelOpen === "full") setSheet("half");
    const below = isSheet ? Math.round(window.innerHeight * HALF) + 40 : 140;
    driveRef.current(r.coords, () => egg.show(`Sunday drive complete. ${lengthText(r, region?.units ?? "imperial")} of smiles.`), below);
  });
  useSearchEgg((e) => {
    egg.show(e.say);
    if (e.sunday) {
      setGolden(true);
      window.setTimeout(() => setGolden(false), 4500);
    }
  });
  const gloveFind = useGlovebox(panelRef, isSheet && home && !adding && !selectedId && !selectedSpotId && panelOpen === "full");

  const showCards = phoneOrUnknown && home && !adding && (sheet === "closed" || sheet === "peek") && items.length > 0;
  // A camera's card and a half-open page leave no map between them on a phone:
  // the page tucks down while the card is open, and comes back after (plan 138).
  const tucked = useRef(false);
  function pickCamera(at: [number, number] | null) {
    if (at) {
      if (!cameraPicked) tucked.current = isSheet && !adding && panelOpen === "half";
      if (tucked.current) setSheet(home ? "closed" : "peek");
      setHuSelected(null);
      setHuPlace(null);
      setSkyOpen(false);
    } else if (cameraPicked && tucked.current) {
      tucked.current = false;
      if (sheet === "closed" || sheet === "peek") setSheet("half");
    }
    setCameraPicked(at);
  }

  function openSky(on: boolean) {
    if (on) {
      setHuSelected(null);
      setHuPlace(null);
      setCameraPicked(null);
    }
    setSkyOpen(on);
  }
  /** "Good roads nearby" on that card: the best road near here and the ones around it. "Roads away from town" looks only at the darkest quarter. */
  async function roadsNearby(dark: boolean) {
    const [lon, lat] = origin;
    const good = (miles: number) => roads.filter((r) => r.category === "drivers" && r.scores.overall >= DARK_SCORE && haversineMi(origin, r.start as LL) < miles);
    // By day, close by first; getting away from town lights takes longer.
    const close = dark ? [] : good(NEAR_MILES);
    const near = close.length ? close : good(DARK_MILES);
    const d = near.length && dark ? await loadPlaces().catch(() => null) : null;
    if (!near.length || (dark && !d)) return egg.show("No good roads loaded around here. Zoom in on an area and try again.", 5000);
    const towns = d?.places.filter((p) => Math.abs(p[3] - lat) < 2 && Math.abs(p[2] - lon) < 2.6);
    const among = towns ? near.map((r) => ({ r, light: townLight(r.start as LL, towns) })).sort((a, b) => a.light - b.light).slice(0, Math.max(5, Math.ceil(near.length / 4))).map((x) => x.r) : near;
    const best = among.reduce((a, b) => (b.scores.overall > a.scores.overall ? b : a));
    const at: LL = [(best.bbox[0] + best.bbox[2]) / 2, (best.bbox[1] + best.bbox[3]) / 2];
    setSkyOpen(false);
    setShowRoads(true);
    if (window.location.pathname !== "/") router.push("/");
    setFocus({ bbox: [at[0] - 0.22, at[1] - 0.16, at[0] + 0.22, at[1] + 0.16], key: Date.now(), fly: true });
    setSheet("half");
    egg.show(`${dark ? "Darker skies" : "Good roads"}${best.near ? ` near ${best.near.split(";")[0]}` : " out here"}`, 4000);
  }

  // Where the Tonight pill goes, and in its place: this matters more.
  const roadsOut = roadsMissing && home && showRoads && !overlay && !adding && !pick && !selectedId && !selectedSpotId && !cameraPicked && !huSelected && !huPlace && !skyOpen;

  const sheetClass = isSheet ? ` sheet-${panelOpen}` : "";
  // Plan 40: the road cards pull up into the list, and in the installed app the
  // road pill opens it too, so List only shows when there are no cards to pull.
  const listChip = phoneOrUnknown && home && !adding && items.length === 0 && (
    <button type="button" className="map-chip list-chip" onClick={() => setSheet(sheet === "closed" || sheet === "peek" ? "half" : "closed")}>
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
          {isSheet && (
            <SheetGrip
              state={panelOpen}
              title={adding ? "Adding a spot" : overlay?.title ?? null}
              canClose={home && !adding}
              drag={sheetDrag}
              onSnap={onSheetSnap}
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
          {isSheet && home && (
            <div className="glovebox" aria-hidden="true">
              <b>You opened the glovebox</b>
              <GloveItems items={gloveFind} />
            </div>
          )}
        </section>
        <div className={`shell-map${golden ? " golden" : ""}`}>
          {egg.say && <p className="egg-say" role="status">{egg.say}</p>}
          {loadError && <p className="load-error">{loadError}</p>}
          <MapSkeleton nights={nights} />
          {region && (
            <MapView
              roads={mapRoads}
              fadeKey={`${filters.view}|${showRoads}`}
              scoreKey={scoreKey}
              far={farRoads}
              farTries={roadTries}
              regionBbox={region.bbox}
              selectedId={selectedId}
              hoverId={hoverId}
              satellite={satellite}
              cameras={cameras}
              routeCameras={routeCameras}
              tripLine={overlay?.line ?? routeCameras?.way ?? null}
              theme={mapStyle}
              focus={focus}
              placing={placing}
              myLocation={myLocation}
              layoutKey={`${isSheet}-${panelOpen}-${panelWide}`}
              phone={isSheet}
              spots={mapSpots}
              focusSpot={focusSpot}
              pick={pick}
              bottomInset={bottomInset}
              leftInset={desk ? (panelWide ? 520 : 420) : 0}
              topInset={desk ? 52 : 0}
              onPickPoint={(ll) => pickHandlers.current?.onPickPoint(ll)}
              onPickRoad={(id) => pickHandlers.current?.onPickRoad(id)}
              onTraceRoad={(t) => pickHandlers.current?.onTraceRoad(t)}
              extendRef={extendRef}
              driveRef={driveRef}
              onSelect={selectRoad}
              selectedSpotId={selectedSpotId}
              onSelectSpot={overlay?.onTap ?? doFocusSpot}
              headsUps={headsUps}
              onSelectHeadsUp={(id) => { setHuSelected(id); setHuPlace(null); setCameraPicked(null); setSkyOpen(false); }}
              cameraPicked={cameraPicked}
              onSelectCamera={pickCamera}
              meId={user?.id ?? null}
              spotScore={spotScore}
              onHover={setHoverId}
              onBounds={onBounds}
              onEmptyTap={isSheet ? tapMap : undefined}
            />
          )}
          <div className="map-top-left">
            {home && !adding && !pick && <PlaceSearch trips={TRIPS_ON && isSheet} />}
            {/* Phone browsers (plan 38): the chips scroll sideways in one row beside the search. */}
            <div className="map-top-chips">
              {listChip}
              {home && !adding && !pick && <RouteChip />}
              {home && !adding && !pick && <SundayLink as="chip" />}
              {overlayChip}
            </div>
          </div>
          {/* The installed phone app's floating top (11.51); CSS shows one or the other. */}
          {isSheet && !adding && !pick && (
            <AppBar home={home}>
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
                if (posted) refreshHeadsUps();
              }}
            />
          )}
          {cameraPicked && !huPlace && !adding && !pick && <CameraCard at={cameraPicked} up={!isSheet || panelOpen !== "closed"} onClose={() => pickCamera(null)} />}
          {roadsOut && <RoadsOut onRetry={retryRoads} />}
          {bounds && !adding && !pick && (
            <Tonight
              center={[(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]}
              close={isClose(bounds)}
              pill={home && !roadsOut && !cameraPicked && !huSelected && !addOpen && panelOpen !== "full"}
              up={!isSheet || panelOpen !== "closed"}
              open={skyOpen}
              onOpen={openSky}
              onTop={setSky}
              onRoads={roadsNearby}
            />
          )}
          {huSelected && !huPlace && (() => {
            const h = headsUps.find((x) => x.id === huSelected);
            return h ? (
              <HeadsUpCard
                headsUp={h}
                signedIn={!!user && !!profile}
                onClose={() => setHuSelected(null)}
                onChanged={() => { setHuSelected(null); refreshHeadsUps(); }}
              />
            ) : null;
          })()}
          {showCards && <ItemCards items={items.slice(0, 15)} scoreKey={scoreKey} units={region?.units ?? "imperial"} drag={sheetDrag} onList={() => setSheet("half")} />}
          {!adding && !pick && (
            <>
            {/* The + menu opens like a speed dial: the map dims (a tap on it closes the menu),
                the other buttons step aside, and the choices sit right above the + (plan 23). */}
            {addOpen && <button type="button" className="add-scrim" aria-label="Close the add menu" tabIndex={-1} onClick={() => setAddOpen(false)} />}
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
              {/* Only on a computer: a phone has enough buttons, and its pill comes back with the app. */}
              {!addOpen && !isSheet && mounted && sky && (
                <button type="button" className="locate-button sky-button" aria-pressed={skyOpen} aria-label={sky.short} title={sky.short} onClick={() => openSky(!skyOpen)}>
                  <TonightIcon kind={sky.kind} size={26} />
                </button>
              )}
              {!addOpen && <MapLookButton />}
              {!addOpen && <CameraButton farOut={farOut} />}
              {!addOpen && <button type="button" className="locate-button" aria-label="Center the map on me" title="Center on me" onClick={locateAndCenter} aria-busy={locating && !myLocation}>
                {/* An arrowhead with two winged tips (plan 35); filled in while your location is on. */}
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                  <path d="M12 3 19.5 20.5 12 16.2 4.5 20.5Z" fill={locSource === "gps" ? "currentColor" : "none"}
                    stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                </svg>
              </button>}
              <button type="button" className="add-toggle" aria-expanded={addOpen} aria-label={addOpen ? "Close" : "Add a road, a place, or a heads-up"} onClick={() => setAddOpen(!addOpen)}>
                <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            </>
          )}
          {lookOpen && <MapLookSheet onClose={closeLook} />}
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
