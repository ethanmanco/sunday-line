"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { FocusRequest } from "../MapView";
import { haversineMi, type Bounds } from "@/lib/roads";
import type { LL, PickHandlers, PickState, SheetState } from "@/lib/mapShell";
import { readStart } from "@/lib/startAt";

/** The local view around a location: about 50 miles across, the drives near you, not just your street. */
export const localView = (ll: LL): Bounds => [ll[0] - 0.45, ll[1] - 0.33, ll[0] + 0.45, ll[1] + 0.33];
const aroundMe = (ll: LL): Bounds => [ll[0] - 0.12, ll[1] - 0.09, ll[0] + 0.12, ll[1] + 0.09];
/** How long to wait for the browser to say where you are: past both of its own limits below. */
const GIVE_UP_MS = 26_000;
const metersApart = (a: LL, b: LL) => haversineMi(a, b) * 1609.344;

/**
 * Where distances run from (split from MapShell, 13.24): the phone's location,
 * a point set on the map, or a town from the search. All of it stays in this
 * page's memory only. Never sent anywhere or saved.
 */
export function useMyLocation(o: {
  home: boolean;
  setFocus: (f: FocusRequest) => void;
  setPick: (state: PickState | null, handlers?: PickHandlers) => void;
  setSheet: Dispatch<SetStateAction<SheetState>>;
}) {
  const { home, setFocus, setPick, setSheet } = o;
  const [myLocation, setMyLocation] = useState<LL | null>(null);
  const myLocationLatest = useRef<LL | null>(null);
  myLocationLatest.current = myLocation;
  // Where myLocation came from: the phone's location, or a point picked on the map.
  const [locSource, setLocSource] = useState<"gps" | "set" | "place" | null>(null);
  const locSourceRef = useRef(locSource);
  locSourceRef.current = locSource;
  // A town picked in the search box (11.32).
  const [placeName, setPlaceName] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [settingLoc, setSettingLoc] = useState(false);
  const centerAfterLocate = useRef(false);
  /** Where the map was last centered on you, so a fresh fix at the same spot doesn't move it again. */
  const centeredOn = useRef<LL | null>(null);
  /** The last place the browser gave us. */
  const lastFix = useRef<LL | null>(null);
  /** The question to the browser that's still open, if any. */
  const asking = useRef(0);

  const locateMe = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationError("This browser can't share a location.");
      return;
    }
    if (asking.current) return;
    // Firefox can leave the question open for good (its permission bubble passed
    // over, or no answer at all), and its own time limit doesn't run then. So
    // this one stops waiting, and the next press asks again (plan 99).
    const mine = window.setTimeout(() => (lastFix.current ? done() : failed()), GIVE_UP_MS);
    asking.current = mine;
    const done = (): boolean => {
      window.clearTimeout(mine);
      if (asking.current !== mine) return false;
      asking.current = 0;
      setLocating(false);
      return true;
    };
    setLocating(true);
    setLocationError(null);
    const got = (pos: GeolocationPosition) => {
      done();
      const ll: LL = [pos.coords.longitude, pos.coords.latitude];
      lastFix.current = ll;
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
      if (!done()) return;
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
  }, [setFocus]);

  /** The round button on the map: find me, center there, north up. It centers on
   *  the last fix right away, every time it's pressed, and asks the phone again
   *  (11.71): you may have driven somewhere since, and the old fix would keep
   *  you where you left. */
  function locateAndCenter() {
    const ll = lastFix.current;
    centeredOn.current = ll;
    if (ll) {
      setMyLocation(ll);
      setLocSource("gps");
      setFocus({ bbox: aroundMe(ll), key: Date.now() });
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
  }, [home, setPick, setSheet]);

  // Coming back to the app with your location on: update the dot and distances
  // quietly (the map stays where it is), so they don't stay where you were.
  useEffect(() => {
    if (!navigator.geolocation) return;
    const onShow = () => {
      if (document.visibilityState !== "visible" || locSourceRef.current !== "gps") return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (locSourceRef.current !== "gps") return;
          lastFix.current = [pos.coords.longitude, pos.coords.latitude];
          setMyLocation(lastFix.current);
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
  // page keep their own view. The only thing saved is that we already asked.
  const openedHome = useRef(home);
  // Still finding out, on opening, where you are: the map holds its first look
  // for it (plan 94). Not while the browser is asking, which can take any time.
  const [placing, setPlacing] = useState(home);
  useEffect(() => {
    // From a city page (plan 168): start there instead of where you are.
    const at = openedHome.current ? readStart(window.location.hash) : null;
    if (at) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      openedHome.current = false;
      setPlacing(false);
      setMyLocation(at.point);
      setLocSource("place");
      setPlaceName(at.name);
      setFocus({ bbox: localView(at.point), key: Date.now(), opening: true });
      return;
    }
    // The router's path, not window.location: arriving from another page, the
    // address bar updates just after this runs.
    if (!openedHome.current || window.location.search.includes("spot=") || !navigator.geolocation) {
      setPlacing(false);
      return;
    }
    const ASKED = "sl-asked-location";
    let live = true;
    const go = () => navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPlacing(false);
        // Something else took over the map meanwhile (a link, a search): leave it.
        if (!live || window.location.pathname !== "/" || window.location.search.includes("spot=") || locSourceRef.current) return;
        const ll: LL = [pos.coords.longitude, pos.coords.latitude];
        lastFix.current = ll;
        setMyLocation(ll);
        setLocSource("gps");
        setFocus({ bbox: localView(ll), key: Date.now(), fly: true, opening: true });
      },
      () => setPlacing(false),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 },
    );
    const ask = () => {
      setPlacing(false);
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
        .then((p) => live && (p.state === "granted" ? go() : p.state === "prompt" ? ask() : setPlacing(false)))
        .catch(ask);
    } else {
      ask();
    }
    return () => {
      live = false;
    };
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearMyLocation = useCallback(() => { lastFix.current = null; setMyLocation(null); setLocSource(null); setPlaceName(null); }, []);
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
  }, [locSource, setFocus]);

  const originName = locSource === "gps" ? "you" : locSource === "set" ? "your set location" : locSource === "place" && placeName ? placeName : "the map center";

  return {
    myLocation, myLocationLatest, locSource, originName,
    /** The town picked in the place search, if distances run from it. */
    placeName: locSource === "place" ? placeName : null,
    locating, locationError, settingLoc, setSettingLoc,
    locateMe, locateAndCenter, startSettingLocation, clearMyLocation, goToPlace, placing,
  };
}
