"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { decodePolyline } from "@/lib/polyline";
import { spotColors, spotFeatures, spotPinIcon, spotsBbox, stopIcon, type Spot } from "@/lib/spots";
import { addRunLight, glowOf, paintSpotLight, runLight, setGlow, spotGlow, spotRoadLayers } from "@/lib/roadLight";
import { headsUpIcon, headsUpIconId, type HeadsUp } from "@/lib/headsUps";
import type { PickState } from "@/lib/mapShell";
import { extendOnMap, traceRoadAt, type RoadExtender, type TracedRoad } from "@/lib/traceRoad";
import { sundayDrive } from "@/lib/sundayDrive";
import { distToLine, KEEP_PX, pickHover } from "@/lib/hoverPick";
import { roadChanges, type DrawnRoads } from "@/lib/roadFeatures";
import { addFarProtocol, FAR, farPickable, farRoad, farSource, showFar, type FarRoads } from "@/lib/farRoads";
import { wipe } from "@/lib/mapWipe";
import { reducedMotion, sheetEase, SHEET_MS } from "@/lib/sheetMotion";
import type { FilterSpecification, GeoJSONSource, LayerSpecification, Map as MLMap, Marker as MLMarker } from "maplibre-gl";
import { baseStyle, checkStreets, landmarkIcon, roadLayers, ROADS_BEFORE, scoreRamp, streetsRequest, watchStreets } from "@/lib/mapStyle";
import { addCameraLayers, showCameras, showRouteCameras } from "@/lib/cameras";
import { applyTheme, baseVisibility, glowColor, isLightMap, themedRoadLayers, themedStyle, type MapTheme } from "@/lib/mapThemes";
import type { Bounds } from "@/lib/roads";
import type { LoadedRoad } from "@/lib/types";

export interface FocusRequest {
  bbox: [number, number, number, number];
  key: number;
  exact?: boolean; // restore a saved view instead of framing a road
  start?: boolean; // back to the view the map opened with, with the same margins
  fly?: boolean; // a long move: fly there, keeping the area clear of the floating controls
  opening?: boolean; // the app opening on where you are: fade there instead of flying
}

/** The room around the whole country when the map opens, and when the logo goes back to that view (plan 88). */
const START_EDGE = 16;
const OPEN_FADE_MS = 160;
/** How long the opening waits for the finished picture, and for where you are, before showing what there is. */
const OPEN_WAIT_MS = 1800;
const PLACE_WAIT_MS = 1200;

/** How far down the map the floating search and chips reach (0 when nothing floats there). */
function topOverlay(container: HTMLElement): number {
  const box = container.getBoundingClientRect();
  let bottom = 0;
  for (const el of document.querySelectorAll<HTMLElement>(".app-bar, .map-top-left")) {
    const r = el.getBoundingClientRect();
    if (!r.height || r.bottom <= box.top || r.top > box.top + box.height / 2) continue;
    // The app bar spans the screen but only its rows are solid: measure those.
    const parts = el.classList.contains("app-bar") ? [...el.children].filter((c) => !c.classList.contains("you-menu")) : [el];
    for (const p of parts) {
      const pr = p.getBoundingClientRect();
      if (pr.height && pr.right > box.left && pr.left < box.right) bottom = Math.max(bottom, pr.bottom - box.top);
    }
  }
  return Math.max(0, Math.min(bottom, box.height / 3));
}

interface Props {
  roads: LoadedRoad[];
  /** Which set of roads this is (the view: Driver's roads, Scenic...). A new one fades in (plan 41). */
  fadeKey?: string;
  scoreKey: "overall" | "scenic" | "twisty";
  regionBbox: [number, number, number, number];
  selectedId: string | null;
  hoverId: string | null;
  satellite: boolean;
  /** License plate cameras (plan 53). */
  cameras?: boolean;
  /** The cameras along the open route (plan 101). */
  routeCameras?: [number, number][] | null;
  theme: MapTheme;
  /** Every road, zoomed out (plan 86); null hides them. */
  far: FarRoads | null;
  focus: FocusRequest | null;
  myLocation: [number, number] | null;
  /** Changes when the space around the map changes (phone full-map button). */
  layoutKey?: string;
  /** Spots approved for the public map. */
  spots?: Spot[];
  /** Fly to and highlight one spot (change key to repeat). */
  focusSpot?: { id: string; key: number } | null;
  /** Adding a spot on this map: what to draw, and taps go to the handlers. */
  pick?: PickState | null;
  onPickPoint?: (ll: [number, number]) => void;
  onPickRoad?: (id: string) => void;
  onTraceRoad?: (t: TracedRoad) => void;
  /** Filled with a way to make a picked road longer on this map. */
  extendRef?: { current: RoadExtender | null };
  /** Easter egg 1 (plan 28): drive a little car along a road. Returns a stop function. */
  driveRef?: { current: ((coords: [number, number][], done: () => void, below?: number) => () => void) | null };
  /** Pixels hidden at the bottom (the phone sheet), kept clear when fitting views. */
  bottomInset?: number;
  /** Desktop (plan 56): the width of the list floating over the map's left side. */
  leftInset?: number;
  /** Desktop (plan 56): the height of the glass top bar over the map's top edge. */
  topInset?: number;
  /** Opening, still finding out where you are: hold the first look for it (plan 94). */
  placing?: boolean;
  /** `cell`: the square of a road that's only on the zoomed-out map. */
  onSelect: (id: string, cell?: string) => void;
  /** The selected spot, drawn like a selected road. */
  selectedSpotId?: string | null;
  onSelectSpot?: (id: string) => void;
  /** Who's looking (their spots are teal) and a spot road's score, if any (11.48). */
  meId?: string | null;
  spotScore?: (s: Spot) => number | null;
  /** Live heads-ups (11.39) and what happens when one is tapped. */
  headsUps?: HeadsUp[];
  onSelectHeadsUp?: (id: string) => void;
  /** A tap on the map that hit nothing (no road, spot or heads-up). */
  onEmptyTap?: () => void;
  onHover: (id: string | null) => void;
  onBounds: (b: Bounds, zoom: number) => void;
}

type LL = [number, number];
/** One road for a source of its own (roads-hover, roads-picked), in pieces if it's from the zoomed-out tiles. */
const litRoad = (lines: LL[][], score: number): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: lines.map((coordinates) => ({ type: "Feature", properties: { score }, geometry: { type: "LineString", coordinates } })),
});
/** Opening a road frames it first (600 to 700 ms), then the light runs. */
const RUN_AFTER_MS = 750;

/** Pixels drawn per screen pixel: the screen's own, at most 2 (13.2). */
function sharpness(): number {
  return Math.min(window.devicePixelRatio || 1, 2);
}

/**
 * The roads-in-view area (plan 49): the whole map as it is with the sheet down,
 * around the view's center. The sheet only moves that center up into the open
 * space, so the area stays put as it opens and closes: the list you pull up is
 * the cards you saw, and the cards you go back to are the list.
 */
function viewBounds(map: MLMap): [number, number, number, number] {
  const { clientWidth: c0, clientHeight: h } = map.getCanvas();
  // Across: only the part beside the desktop list (plan 56). Up and down: below
  // the desktop top bar, the whole height around the center, so the phone
  // sheet's glide changes nothing.
  const pad = map.getPadding();
  const w = c0 - (pad.left ?? 0) - (pad.right ?? 0);
  const hh = h - (pad.top ?? 0);
  const c = map.project(map.getCenter());
  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => map.unproject([c.x + (x * w) / 2, c.y + (y * hh) / 2]));
  const lng = pts.map((p) => p.lng), lat = pts.map((p) => p.lat);
  return [Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)];
}

// Asked for as soon as this file is here, not once the page has started up (plan 77).
if (typeof window !== "undefined") {
  checkStreets();
  import("maplibre-gl").catch(() => {});
}

export default function MapView(props: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  // The hovered road: its line, what's drawn now, and how to draw it (set each render).
  const drawn = useRef<DrawnRoads>(new Map());
  const hoverDrawn = useRef<string | null>(null);
  const drawHover = useRef<(id: string | null) => void>(() => {});
  /** The road the mouse is on, when it's only on the zoomed-out map (plan 86). */
  const farLit = useRef<{ id: string; cell: string; score: number; lines: [number, number][][] } | null>(null);
  const markerRef = useRef<MLMarker | null>(null);
  const pinRef = useRef<MLMarker | null>(null);
  const mlRef = useRef<typeof import("maplibre-gl") | null>(null);
  const [ready, setReady] = useState(false);
  const cb = useRef(props);
  // The map style the map is drawn in now (11.63); changes repaint it in place.
  const theme = useRef<MapTheme>(props.theme);
  cb.current = props;

  const lightMap = isLightMap(props.theme) && !props.satellite;

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    let resize: ResizeObserver | null = null;
    (async () => {
      const ml = await import("maplibre-gl");
      if (cancelled || !el.current) return;
      mlRef.current = ml;
      // The version is in the address because the service worker keeps this file
      // for good: without it, a phone ran a new MapLibre with an old saved helper.
      ml.setWorkerUrl(`/maplibre/maplibre-gl-worker.mjs?v=${ml.getVersion()}`);
      // Opened on a road (a link): the map starts there, not on the whole country (plan 77).
      addFarProtocol(ml);
      const at = cb.current.focus && !cb.current.focus.fly && !cb.current.focus.exact ? cb.current.focus.bbox : null;
      const edge = at ? 48 : START_EDGE;
      const map = new ml.Map({
        container: el.current,
        style: themedStyle(baseStyle(), theme.current),
        transformRequest: streetsRequest,
        bounds: at ?? cb.current.regionBbox,
        // Desktop: the region fits beside the list, not under it (plan 56).
        fitBoundsOptions: {
          padding: { top: edge + (cb.current.topInset ?? 0), bottom: edge + (at ? cb.current.bottomInset ?? 0 : 0), right: edge, left: edge + (cb.current.leftInset ?? 0) },
          ...(at ? { maxZoom: 13.5 } : {}),
        },
        // Phones: the credit folds into a small (i) (below); OSM's license needs
        // it on the map itself (full credits are on About too).
        attributionControl: { compact: window.matchMedia("(max-width: 899px)").matches },
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        maxZoom: 17,
        // Phones with 3x screens draw over twice the pixels of 2x for a map that
        // looks nearly the same; 2x keeps moving it smooth (13.2).
        pixelRatio: sharpness(),
      });
      watchStreets(map);
      // Landmark icons (parks, peaks, volcanoes) are drawn here when the map first needs them.
      map.setMissingStyleImageResolver((id) => {
        const img = landmarkIcon(id) ?? headsUpIcon(id) ?? spotPinIcon(id) ?? stopIcon(id);
        if (img && !map.hasImage(id)) map.addImage(id, img, { pixelRatio: 2 });
      });
      // Phones: OSM's attribution guidelines let the credit fold into the (i)
      // once it has been shown, so it folds 5 seconds after the map has drawn
      // (the credit fills in as the map loads), or at the first drag as before.
      // A tap on the (i) shows it again (plan 24).
      if (window.matchMedia("(max-width: 899px)").matches) {
        map.once("idle", () => window.setTimeout(() => {
          const credit = map.getContainer().querySelector(".maplibregl-ctrl-attrib");
          credit?.classList.remove("maplibregl-compact-show");
          credit?.removeAttribute("open");
        }, 5000));
      }
      map.touchZoomRotate.disableRotation();
      map.keyboard.disableRotation();
      map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      // Roads go on as soon as the style is read, not at "load", which waits for
      // every map tile, elevation tile and font first: 1 to 3 seconds on a
      // desktop, which shows the country at a closer zoom than a phone (13.14).
      map.once("style.load", () => {
        // promoteId: roads are added and removed by ID (roadChanges).
        map.addSource("roads", { type: "geojson", promoteId: "id", data: { type: "FeatureCollection", features: [] } });
        drawn.current = new Map();
        map.addSource(FAR, farSource());
        for (const id of ["roads-hover", "roads-picked"]) map.addSource(id, { type: "geojson", tolerance: 0.5, data: { type: "FeatureCollection", features: [] } });
        for (const layer of themedRoadLayers(roadLayers(), theme.current)) map.addLayer(layer, ROADS_BEFORE);
        // Spots (11.48, plan 99): whose a spot is shows as color, the light under a
        // road spot and the slices of a pin. The road on top keeps its score's
        // color when it's rated, or takes its owner's.
        map.addSource("public-spots", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addSource("pick-segment", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addSource("pick-vertices", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        for (const layer of spotRoadLayers(scoreRamp)) map.addLayer(layer, ROADS_BEFORE);
        addRunLight(map, ROADS_BEFORE);
        map.addLayer({
          id: "ps-focus-point", type: "circle", source: "public-spots",
          filter: ["all", ["==", ["geometry-type"], "Point"], ["==", ["get", "id"], ""]],
          paint: { "circle-color": ["get", "color"], "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 8, 14, 13], "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 },
        });
        map.addLayer({
          id: "pick-segment", type: "line", source: "pick-segment",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#f5a524", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 5, 14, 10] },
        });
        map.addLayer({
          id: "pick-vertices", type: "circle", source: "pick-vertices",
          paint: { "circle-color": "#f5a524", "circle-radius": 5, "circle-stroke-color": "#0b0d11", "circle-stroke-width": 2 },
        });
        map.addLayer({
          id: "ps-point", type: "symbol", source: "public-spots", filter: ["==", ["geometry-type"], "Point"],
          layout: {
            "icon-image": ["get", "icon"], "icon-allow-overlap": true, "icon-ignore-placement": true,
            "icon-size": ["interpolate", ["linear"], ["zoom"], 6, 0.5, 14, 1],
          },
        } as LayerSpecification);
        // Heads-ups sit on top of everything, so they're easy to see and tap.
        map.addSource("heads-ups", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({
          id: "hu-icons", type: "symbol", source: "heads-ups", minzoom: 6,
          layout: {
            "icon-image": ["get", "icon"], "icon-allow-overlap": true, "icon-ignore-placement": true,
            "icon-size": ["interpolate", ["linear"], ["zoom"], 6, 0.6, 12, 1],
          },
        });
        // Cameras (plan 53): above the roads and spots, below heads-ups; empty until turned on.
        addCameraLayers(map, "hu-icons");
        setReady(true);
        cb.current.onBounds(viewBounds(map), map.getZoom());
      });
      map.on("moveend", (e) => {
        // The sheet's glide moves nothing in view (see viewBounds); skip its in-between step.
        if ((e as { sheetGlide?: boolean }).sheetGlide) return;
        cb.current.onBounds(viewBounds(map), map.getZoom());
      });
      // Pick the road under a click or tap, with some room for fingers.
      map.on("click", (e) => {
        const p = e.point;
        // Adding a spot: taps choose the place or the road.
        const pk = cb.current.pick;
        if (pk) {
          if (pk.mode === "road") {
            const hits = map.queryRenderedFeatures([[p.x - 12, p.y - 12], [p.x + 12, p.y + 12]], { layers: ["sl-line"] });
            if (hits.length) {
              cb.current.onPickRoad?.(hits[0].properties.id as string);
              return;
            }
            const traced = traceRoadAt(map, p);
            if (traced) cb.current.onTraceRoad?.(traced);
            return;
          }
          cb.current.onPickPoint?.([e.lngLat.lng, e.lngLat.lat]);
          return;
        }
        // Heads-ups first: they sit on top of everything.
        const huHits = map.queryRenderedFeatures([[p.x - 14, p.y - 14], [p.x + 14, p.y + 14]], { layers: ["hu-icons"] });
        if (huHits.length && cb.current.onSelectHeadsUp) {
          cb.current.onSelectHeadsUp(huHits[0].properties.id as string);
          return;
        }
        // Spots next: they sit on top of the roads.
        const spotHits = map.queryRenderedFeatures([[p.x - 10, p.y - 10], [p.x + 10, p.y + 10]], { layers: ["ps-point", "ps-line"] });
        const spot = spotHits.length ? cb.current.spots?.find((s) => s.id === spotHits[0].properties.id) : undefined;
        if (spot) {
          cb.current.onSelectSpot?.(spot.id);
          return;
        }
        // With a mouse, the click opens the road that's lit, so it never picks a neighbor (plan 65).
        if (mouse && litByMouse) {
          cb.current.onSelect(litByMouse, farLit.current?.id === litByMouse ? farLit.current.cell : undefined);
          return;
        }
        const hits = map.queryRenderedFeatures(
          [[p.x - 10, p.y - 10], [p.x + 10, p.y + 10]],
          { layers: ["sl-line", ...(farPickable(map.getZoom()) ? [FAR] : [])] },
        );
        const near = hits.filter((f) => f.layer.id !== FAR);
        const on = near.length ? near : hits.filter((f) => farRoad(f));
        if (on.length) {
          const best = on.reduce((a, b) => ((b.properties.score as number) > (a.properties.score as number) ? b : a));
          const far = near.length ? null : farRoad(best);
          cb.current.onSelect(far?.id ?? (best.properties.id as string), far?.cell);
          return;
        }
        cb.current.onEmptyTap?.();
      });
      // Hover is for a mouse. A finger's tap also sends a pretend mouse move, so
      // after tapping a road the map thought the "mouse" was still on it, and the
      // next tap anywhere cleared the lit card (or lit the road the tap touched).
      // Taps and pens are left out; the click below still opens a tapped road.
      let mouse = true;
      let litByMouse: string | null = null;
      const notePointer = (ev: PointerEvent) => {
        mouse = ev.pointerType === "mouse";
      };
      map.getCanvasContainer().addEventListener("pointerdown", notePointer, { capture: true, passive: true });
      map.getCanvasContainer().addEventListener("pointermove", notePointer, { capture: true, passive: true });
      // Plan 65: a road lights within a few pixels of its line, not just on it,
      // and the closest road wins where two are near (lib/hoverPick).
      const lightRoad = (id: string | null) => {
        map.getCanvas().style.cursor = id ? "pointer" : cb.current.pick ? "crosshair" : "";
        // hoverDrawn too: the page can put the light out (a tap on empty map) while the mouse stays put.
        if (id === litByMouse && id === hoverDrawn.current) return;
        litByMouse = id;
        // Drawn here at once, not after the page re-renders, so it keeps up with the cursor.
        drawHover.current(id);
        cb.current.onHover(id);
      };
      const hoverAt = (p: { x: number; y: number }) => {
        const feats = map.queryRenderedFeatures([[p.x - KEEP_PX, p.y - KEEP_PX], [p.x + KEEP_PX, p.y + KEEP_PX]], { layers: farPickable(map.getZoom()) ? ["sl-line", FAR] : ["sl-line"] });
        const near = new Map<string, number>();
        const fars = new Map<string, { id: string; cell: string; score: number; lines: [number, number][][] }>();
        for (const f of feats) {
          const far = f.layer.id === FAR ? farRoad(f) : null;
          const id = far?.id ?? (f.properties.id as string | undefined);
          if (!id || (far && drawn.current.has(id))) continue;
          const g = f.geometry;
          const lines = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
          if (far) {
            // In pieces where it crosses tiles.
            const had = fars.get(id) ?? { ...far, score: f.properties.score as number, lines: [] };
            had.lines.push(...(lines as [number, number][][]));
            fars.set(id, had);
          }
          for (const line of lines) {
            const d = distToLine(p, line.map((c) => map.project(c as [number, number])));
            if (d < (near.get(id) ?? Infinity)) near.set(id, d);
          }
        }
        const lit = pickHover(near, litByMouse);
        farLit.current = (lit && fars.get(lit)) || null;
        lightRoad(lit);
      };
      let hoverFrame = 0;
      let hoverPoint: { x: number; y: number } | null = null;
      map.on("mousemove", (e) => {
        if (!mouse) return;
        hoverPoint = e.point;
        if (!hoverFrame) {
          hoverFrame = requestAnimationFrame(() => {
            hoverFrame = 0;
            // Not while the map moves: the check after it stops is the one that counts (plan 89).
            if (hoverPoint && !map.isMoving()) hoverAt(hoverPoint);
          });
        }
      });
      map.on("moveend", () => {
        if (mouse && hoverPoint) hoverAt(hoverPoint);
      });
      map.on("mouseout", () => {
        if (!mouse) return;
        cancelAnimationFrame(hoverFrame);
        hoverFrame = 0;
        hoverPoint = null;
        lightRoad(null);
      });
      mapRef.current = map;
      if (cb.current.extendRef) cb.current.extendRef.current = (line, atEnd) => extendOnMap(map, line, atEnd);
      if (cb.current.driveRef) cb.current.driveRef.current = (coords, done, below) => sundayDrive(map, ml, coords, done, below);
      // Follow the container's size (for example the phone's full-map button).
      resize = new ResizeObserver(() => {
        if (map.getPixelRatio() !== sharpness()) map.setPixelRatio(sharpness()); // moved to another screen
        map.resize();
      });
      resize.observe(el.current);
      if (process.env.NODE_ENV === "development" || process.env.NEXT_PUBLIC_MAP_DEBUG === "1") {
        // Debug handles for testing in the browser: development, or a local
        // production build made with NEXT_PUBLIC_MAP_DEBUG=1 to measure speed (plan 67).
        const w = window as unknown as { __slmap: MLMap; __slextend: RoadExtender; __sltrace: typeof traceRoadAt };
        w.__slmap = map;
        w.__slextend = (line, atEnd) => extendOnMap(map, line, atEnd);
        w.__sltrace = traceRoadAt;
      }
    })();
    return () => {
      cancelled = true;
      resize?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    mapRef.current?.resize();
  }, [props.layoutKey]);

  // While adding a spot: the chosen stretch, drawn points, the pin, and a crosshair.
  useEffect(() => {
    const map = mapRef.current;
    const ml = mlRef.current;
    if (!ready || !map || !ml) return;
    const pk = props.pick;
    const empty = { type: "FeatureCollection" as const, features: [] };
    (map.getSource("pick-segment") as GeoJSONSource).setData(
      pk?.segment && pk.segment.length > 1
        ? { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pk.segment } }
        : empty,
    );
    (map.getSource("pick-vertices") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: (pk?.mode === "draw" ? pk.vertices : []).map((c) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: c } })),
    });
    pinRef.current?.remove();
    pinRef.current = pk?.mode === "point" && pk.pin ? new ml.Marker({ color: "#f5a524" }).setLngLat(pk.pin).addTo(map) : null;
    map.getCanvas().style.cursor = pk ? "crosshair" : "";
  }, [ready, props.pick]);

  // The sheet covers the bottom of the map; the view's center moves up with it.
  // Plan 42: it glides with the sheet (same time, same easing) instead of
  // jumping in one frame. The padding itself changes at once, holding the map
  // still, so a road framed in the same moment is framed for the new padding.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const next = props.bottomInset ?? 0;
    const left = props.leftInset ?? 0;
    const top = props.topInset ?? 0;
    const pad = { top, left, right: 0, bottom: next };
    const now = map.getPadding();
    if (now.bottom === next && now.left === left && now.top === top) return;
    if (now.left !== left || now.top !== top) {
      // The desktop list and top bar (plan 56): the picture holds still; only the point the map frames around moves.
      const { clientWidth: w, clientHeight: h } = map.getCanvas();
      map.jumpTo({ center: map.unproject([left + (w - left) / 2, top + (h - top - next) / 2]), padding: pad });
      return;
    }
    if (!ready || map.isMoving() || reducedMotion()) {
      map.setPadding(pad);
      return;
    }
    const center = map.getCenter();
    const { clientWidth: w, clientHeight: h } = map.getCanvas();
    // What's drawn at the new focal point now: put it there, so nothing moves yet.
    map.jumpTo({ center: map.unproject([w / 2, (h - next) / 2]), padding: pad }, { sheetGlide: true });
    map.easeTo({ center, duration: SHEET_MS, easing: sheetEase }, { sheetGlide: true });
  }, [ready, props.bottomInset, props.leftInset, props.topInset]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const opts = { me: props.meId ?? null, score: props.spotScore };
    (map.getSource("public-spots") as GeoJSONSource | undefined)?.setData(spotFeatures(props.spots ?? [], opts));
    // Their light: whose they are, or on a day route each road's own color.
    const glows = (props.spots ?? []).flatMap((s) => {
      if (s.kind !== "road" || !s.line) return [];
      const score = s.route ? props.spotScore?.(s) : null;
      return spotGlow(decodePolyline(s.line), typeof score === "number" ? [glowColor(score, props.theme)] : spotColors(s, props.meId ?? null));
    });
    setGlow(map, "spots", glows, lightMap, "owner", FAR);
    // A new look repaints it (paintSpotLight); only a day route's own colors change with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, props.spots, props.meId, props.spotScore, props.theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("heads-ups") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: (props.headsUps ?? []).map((h) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [h.lng, h.lat] },
        properties: { id: h.id, icon: headsUpIconId(h.kind) },
      })),
    });
  }, [ready, props.headsUps]);

  // Fly to a spot (for example one just added) and ring it.
  useEffect(() => {
    const map = mapRef.current;
    const ml = mlRef.current;
    const f = props.focusSpot;
    if (!ready || !map || !ml || !f) return;
    const spot = props.spots?.find((s) => s.id === f.id);
    if (!spot) return;
    const b = spotsBbox([spot]);
    if (b) {
      const pad = b[0] === b[2] ? 0.01 : 0;
      map.fitBounds([b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad], { padding: 60, maxZoom: 14, duration: 700 });
    }
    // The key decides when to fly; spots can update without moving the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, props.focusSpot, props.spots?.length]);

  // The selected spot, lit like a selected road.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const id = props.selectedSpotId ?? "";
    const line = ["all", ["==", ["geometry-type"], "LineString"], ["==", ["get", "id"], id]] as FilterSpecification;
    for (const layer of ["ps-focus-line", "ps-focus-line-top", "ps-focus-core"]) map.setFilter(layer, line);
    map.setFilter("ps-focus-point", ["all", ["==", ["geometry-type"], "Point"], ["has", "color"], ["==", ["get", "id"], id]] as FilterSpecification);
  }, [ready, props.selectedSpotId]);

  // Road lines. They fade in when they first appear (plan 41), and a new view's
  // take over from the last one's (plan 100), but not while panning: every pan resets the whole set, so a fade
  // there would blink every road on screen.
  const shown = useRef<{ count: number; key: string | undefined }>({ count: 0, key: undefined });
  const fade = useRef<{ targets: Map<string, number>; timer: ReturnType<typeof setTimeout> | null; until: number }>({ targets: new Map(), timer: null, until: 0 });
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const key = props.scoreKey;
    const src = map.getSource("roads") as GeoJSONSource | undefined;
    const was = shown.current;
    shown.current = { count: props.roads.length, key: props.fadeKey };
    if (map.getContainer().hasAttribute("data-shown") && !reducedMotion()) {
      if (was.key !== undefined && was.key !== props.fadeKey) wipe(map, ["roads", FAR]);
      else if (was.count === 0 && props.roads.length > 0) fadeRoadsIn(map, fade.current);
    }
    if (!src) return;
    const { next, diff } = roadChanges(drawn.current, props.roads, key);
    drawn.current = next;
    if (!diff) src.setData({ type: "FeatureCollection", features: [...next.values()] });
    else if (diff.add?.length || diff.remove?.length) src.updateData(diff);
  }, [ready, props.roads, props.scoreKey, props.fadeKey]);

  const farMiles = props.far?.minMiles ?? 0;
  const farView = props.far?.set ?? null;
  useEffect(() => {
    if (ready && mapRef.current) showFar(mapRef.current, farView ? { set: farView, minMiles: farMiles } : null);
  }, [ready, farView, farMiles]);

  // The highlighted road: one road in its own source (see sl-hover in mapStyle).
  drawHover.current = (id: string | null) => {
    hoverDrawn.current = id;
    const map = mapRef.current;
    const src = map?.getSource("roads-hover") as GeoJSONSource | undefined;
    if (!src) return;
    const own = id && id !== props.selectedId ? drawn.current.get(id) : undefined;
    const far = id && id !== props.selectedId && farLit.current?.id === id ? farLit.current : null;
    const lines = own ? [own.geometry.coordinates as LL[]] : far?.lines ?? [];
    const score = own?.properties.score ?? far?.score ?? 0;
    src.setData(litRoad(lines, score));
    setGlow(map!, "hover", glowOf(lines, glowColor(score, props.theme)), lightMap, "soft", FAR);
  };

  // The open road, and once it's open a light runs along it (plan 99).
  const picked = useRef<{ id: string | null; coords: unknown; score: number | null; theme?: MapTheme }>({ id: null, coords: null, score: null });
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const f = props.selectedId ? drawn.current.get(props.selectedId) : undefined;
    const now = { id: props.selectedId, coords: f?.geometry.coordinates ?? null, score: f?.properties.score ?? null, theme: props.theme };
    const was = picked.current;
    if (was.id === now.id && was.coords === now.coords && was.score === now.score && was.theme === now.theme) return;
    picked.current = now;
    (map.getSource("roads-picked") as GeoJSONSource | undefined)?.setData(litRoad(f ? [f.geometry.coordinates as LL[]] : [], now.score ?? 0));
    setGlow(map, "picked", f ? glowOf([f.geometry.coordinates as LL[]], glowColor(now.score ?? 0, props.theme)) : [], lightMap, "strong", FAR);
    // A new look repaints it (paintSpotLight).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, props.selectedId, props.roads, props.scoreKey, props.theme]);

  // The light runs once, after the map has flown there: along the open road, or
  // down a day route's roads in the order and the direction they're driven.
  const route = (props.spots ?? []).filter((s) => s.stop && s.line).map((s) => `${s.id}:${s.stop}`).join();
  const runs = props.selectedId ?? props.selectedSpotId ?? (route || null);
  const spotsNow = useRef(props.spots);
  spotsNow.current = props.spots;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !runs) return;
    let stop: (() => void) | null = null;
    const timer = setTimeout(() => {
      const road = drawn.current.get(runs)?.geometry.coordinates as LL[] | undefined;
      const spots = (spotsNow.current ?? []).filter((s) => s.line && (runs === route ? s.stop : s.id === runs));
      const lines = road && runs === props.selectedId ? [road] : spots.map((s) => {
        const line = decodePolyline(s.line!) as LL[];
        const far = (p: LL) => Math.hypot(p[0] - s.lng, p[1] - s.lat);
        return s.stop && far(line[line.length - 1]) < far(line[0]) ? line.reverse() : line;
      });
      stop = runLight(map, lines);
    }, RUN_AFTER_MS);
    return () => {
      clearTimeout(timer);
      stop?.();
    };
    // Only something newly opened starts it, not its details arriving.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, runs]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    // From the list or the cards too.
    drawHover.current(props.hoverId);
  }, [ready, props.hoverId, props.selectedId, props.roads]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    applyTheme(map, theme.current, props.theme);
    theme.current = props.theme;
    paintSpotLight(map, isLightMap(props.theme) && !props.satellite);
    // Dark credit text on light maps (globals.css).
    map.getContainer().toggleAttribute("data-light", isLightMap(props.theme) && !props.satellite);
    for (const [id, on] of Object.entries(baseVisibility(props.satellite))) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    }
  }, [ready, props.satellite, props.theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (ready && map) showCameras(map, !!props.cameras);
  }, [ready, props.cameras]);

  useEffect(() => {
    const map = mapRef.current;
    if (ready && map) showRouteCameras(map, props.routeCameras ?? null, "hu-icons");
  }, [ready, props.routeCameras]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !props.focus) return;
    const [w, s, e, n] = props.focus.bbox;
    if (props.focus.fly) {
      // A long move out (All roads, 11.56): a smooth flight, clear of whatever
      // floats over the top of the map (phone search and chips).
      const top = topOverlay(map.getContainer());
      const cam = map.cameraForBounds([[w, s], [e, n]], { padding: { top: top + 24, bottom: 24, left: 24, right: 24 } });
      if (!cam) return;
      if (!props.focus.opening) {
        map.flyTo({ ...cam, bearing: 0, pitch: 0, duration: 1400 });
        return;
      }
      // Opening on you (plan 90): fade over instead of flying. The first time streets, names and
      // hills are drawn, the browser builds their drawing programs (about 0.4 s), which froze the
      // flight halfway. Standing still nobody sees it, and the first zoom out is ready too.
      // Not shown yet (plan 94): go straight there, and the first look is already around you.
      const box = map.getContainer();
      if (!box.hasAttribute("data-shown")) {
        map.jumpTo({ ...cam, bearing: 0, pitch: 0 });
        return;
      }
      box.removeAttribute("data-shown");
      let shown = false;
      const show = () => {
        shown = true;
        box.setAttribute("data-shown", "");
      };
      const go = window.setTimeout(() => {
        map.jumpTo({ ...cam, bearing: 0, pitch: 0 });
        map.once("idle", show);
      }, OPEN_FADE_MS);
      // A slow connection: show what there is rather than wait for every tile.
      const late = window.setTimeout(show, OPEN_FADE_MS + 900);
      return () => {
        window.clearTimeout(go);
        window.clearTimeout(late);
        if (!shown) show();
      };
    }
    map.fitBounds([[w, s], [e, n]], props.focus.exact ? { padding: 0, duration: 400 } : { padding: props.focus.start ? START_EDGE : 48, maxZoom: 13.5, duration: 600 });
  }, [ready, props.focus]);

  // The first look (plan 94): the map stays hidden behind the faint road lines
  // (globals.css) until the ground, names and roads are all drawn, then fades in
  // once. Before, it showed itself in pieces: an empty map, your dot alone, a
  // fade out to move to you, roads, and the map under them last.
  const opened = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || opened.current) return;
    let soon: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      opened.current = true;
      stop();
      map.getContainer().setAttribute("data-shown", "");
    };
    const drawn = () => {
      if (!map.areTilesLoaded()) return;
      // No roads yet (or none to show): give them a moment to come along.
      if (cb.current.roads.length) show();
      else soon ??= setTimeout(show, 500);
    };
    const late = setTimeout(show, props.placing ? PLACE_WAIT_MS : OPEN_WAIT_MS);
    const stop = () => {
      clearTimeout(late);
      clearTimeout(soon);
      map.off("render", drawn);
    };
    if (!props.placing) {
      map.on("render", drawn);
      map.triggerRepaint();
    }
    return stop;
  }, [ready, props.placing]);

  useEffect(() => {
    const map = mapRef.current;
    const ml = mlRef.current;
    if (!ready || !map || !ml) return;
    markerRef.current?.remove();
    markerRef.current = null;
    if (props.myLocation) {
      const dot = document.createElement("div");
      dot.className = "me-dot";
      dot.setAttribute("aria-label", "Your location");
      markerRef.current = new ml.Marker({ element: dot }).setLngLat(props.myLocation).addTo(map);
    }
  }, [ready, props.myLocation]);

  return (
    <div
      ref={el}
      className="map"
      role="region"
      aria-label="Map of the roads. The list next to it has every road on the map, with the same scores."
    />
  );
}

/** The road layers that fade in, with the paint property that does it. */
const FADE_LAYERS: [string, "line-opacity" | "text-opacity"][] = [
  ["sl-far", "line-opacity"], ["sl-glow", "line-opacity"], ["sl-casing", "line-opacity"], ["sl-line", "line-opacity"], ["sl-scenic", "line-opacity"], ["sl-names", "text-opacity"],
];
const FADE_MS = 350;

/**
 * Plan 41: drop the road layers to clear at once, then ease them back over
 * FADE_MS. Plain-number opacities fade on the GPU, so no road is reprocessed.
 * Roads that arrive mid-fade join it. The layers' own values are read once per
 * fade (not mid-fade, when they're partway), so the fade always ends on them.
 */
function fadeRoadsIn(map: MLMap, f: { targets: Map<string, number>; timer: ReturnType<typeof setTimeout> | null; until: number }) {
  const now = Date.now();
  if (now >= f.until) {
    f.targets.clear();
    for (const [id, prop] of FADE_LAYERS) {
      if (!map.getLayer(id)) continue;
      const v = map.getPaintProperty(id, prop);
      const target = v === undefined ? 1 : v;
      if (typeof target === "number") f.targets.set(id, target);
    }
  }
  f.until = now + FADE_MS + 60;
  if (f.timer) clearTimeout(f.timer);
  for (const [id, prop] of FADE_LAYERS) {
    if (!f.targets.has(id) || !map.getLayer(id)) continue;
    map.setPaintProperty(id, `${prop}-transition`, { duration: 0, delay: 0 });
    map.setPaintProperty(id, prop, 0);
  }
  // A beat later, so the clear frame is drawn before the fade starts from it.
  f.timer = setTimeout(() => {
    f.timer = null;
    for (const [id, prop] of FADE_LAYERS) {
      const target = f.targets.get(id);
      if (target === undefined || !map.getLayer(id)) continue;
      map.setPaintProperty(id, `${prop}-transition`, { duration: FADE_MS, delay: 0 });
      map.setPaintProperty(id, prop, target);
    }
  }, 30);
}
