"use client";

import { useEffect, useMemo, useState } from "react";
import { CameraIcon } from "@/components/ActionIcons";
import { goAround, wayBetween, type Around, type Between } from "@/lib/betweenRoads";
import { camerasAlongEach } from "@/lib/cameras";
import { TRIPS_ON } from "@/lib/config";
import { linkPoints, type RouteStop, type StopsPerRoad } from "@/lib/dayRoute";
import { useMapShell } from "@/lib/mapShell";
import { decodePolyline } from "@/lib/polyline";
import type { Bounds } from "@/lib/roads";
import { minutes } from "@/lib/trip";

type LL = [number, number];

export interface FoundCameras {
  /** How many are along each road, by its ID. A road without a line isn't here. */
  onRoad: Map<string, number>;
  /** Every one of them once: two roads can share a camera where they meet. */
  all: LL[];
}

/** The plate cameras mapped along a route's roads (plan 101). Null while looking; "failed" if they didn't load. */
export function useRouteCameras(stops: RouteStop[]): FoundCameras | "failed" | null {
  const [found, setFound] = useState<FoundCameras | "failed" | null>(null);
  // A new order is the same roads.
  const key = stops.map((s) => s.id).sort().join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const roads = useMemo(() => stops.filter((s) => s.line), [key]);
  useEffect(() => {
    if (!roads.length) return setFound(null);
    let live = true;
    setFound(null);
    camerasAlongEach(roads.map((s) => decodePolyline(s.line)))
      .then((each) => {
        if (!live) return;
        setFound({
          onRoad: new Map(roads.map((s, i) => [s.id, each[i].length])),
          all: [...new Map(each.flat().map((c) => [c.join(), c])).values()],
        });
      })
      .catch(() => live && setFound("failed"));
    return () => {
      live = false;
    };
  }, [roads]);
  return found;
}

export interface BetweenRoads {
  /** The way between the roads in this order (plan 136). Null while it's worked out, or when there's nothing to: one road, or no routing service. */
  now: Between | "failed" | null;
  looking: boolean;
  /** "Go around them" is ticked. */
  wanted: boolean;
  setWanted: (on: boolean) => void;
  /** The way around: null while it's worked out, "none" if there isn't one. */
  around: Around | "none" | null;
}

// Ways worked out this visit, so going back to an order doesn't ask again. In memory only.
const ways = new Map<string, Between>();
const arounds = new Map<string, Around | "none">();
/** Dragging roads around passes through orders nobody wants: wait for the last one. */
const SETTLE_MS = 500;

/** The cameras on the way between a route's roads, in the order they're in, and the way around them when asked. */
export function useBetweenRoads(stops: RouteStop[], per: StopsPerRoad, found: FoundCameras | "failed" | null): BetweenRoads {
  const [now, setNow] = useState<{ key: string; way: Between | "failed" } | null>(null);
  const [around, setAround] = useState<{ key: string; way: Around | "none" } | null>(null);
  const [wanted, setWanted] = useState(false);
  const key = TRIPS_ON && stops.length > 1 && stops.every((s) => s.line) ? linkPoints(stops, per).map((x) => x.p.join()).join(";") : "";
  const onRoads = found && found !== "failed" ? found.all : null;

  useEffect(() => {
    if (!key || !onRoads) return;
    const had = ways.get(key);
    if (had) return setNow({ key, way: had });
    const work = new AbortController();
    const t = setTimeout(() => {
      wayBetween(stops, per, onRoads, work.signal)
        .then((way) => {
          ways.set(key, way);
          if (!work.signal.aborted) setNow({ key, way });
        })
        .catch(() => !work.signal.aborted && setNow({ key, way: "failed" }));
    }, SETTLE_MS);
    return () => {
      clearTimeout(t);
      work.abort();
    };
    // The key has the roads, their order and direction, and the stops on each.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, onRoads]);

  const way = now && now.key === key ? now.way : null;
  const some = way && way !== "failed" && way.cameras.length ? way : null;
  useEffect(() => {
    if (!wanted || !some || !onRoads) return;
    const had = arounds.get(key);
    if (had) return setAround({ key, way: had });
    const work = new AbortController();
    goAround(stops, per, some, onRoads, work.signal)
      .then((a) => {
        arounds.set(key, a ?? "none");
        if (!work.signal.aborted) setAround({ key, way: a ?? "none" });
      })
      .catch(() => !work.signal.aborted && setAround({ key, way: "none" }));
    return () => work.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, some]);

  return {
    now: way,
    looking: Boolean(key) && !way,
    wanted: wanted && Boolean(some),
    setWanted,
    around: wanted && some && around?.key === key ? around.way : null,
  };
}

/** The way being driven: around the cameras when that's ticked and there is one. */
const driven = (b?: BetweenRoads): Between | null => (b?.around && b.around !== "none" ? b.around : b?.now && b.now !== "failed" ? b.now : null);
/** The extra stops that hold a maps app on the way around. */
export const viaOf = (b: BetweenRoads) => (b.around && b.around !== "none" ? b.around.via : undefined);

/** "2 plate cameras", for a road in the list; null when it has none or isn't known. */
export function camerasOn(found: FoundCameras | "failed" | null, id: string): string | null {
  const n = found && found !== "failed" ? found.onRoad.get(id) : 0;
  return n ? `${n} plate ${n === 1 ? "camera" : "cameras"}`.replaceAll(" ", "\u00a0") : null;
}

/** The route's cameras: how many are on its roads, how many are on the way between them, and a way to see them on the map. */
export default function RouteCameras({ found, stops, between }: { found: FoundCameras | "failed" | null; stops: RouteStop[]; between?: BetweenRoads }) {
  const shell = useMapShell();
  const setRouteCameras = shell?.setRouteCameras;
  const way = driven(between);
  // On the map while the page is open, at any zoom, with the way between the roads.
  useEffect(() => {
    if (!setRouteCameras || !found || found === "failed") return;
    setRouteCameras({ on: found.all, between: way?.cameras ?? [], way: way?.way.line ?? null });
    return () => setRouteCameras(null);
  }, [found, way, setRouteCameras]);
  if (!found) return null;
  const on = found === "failed" ? [] : found.all;
  const off = way?.cameras ?? [];
  const n = on.length + off.length;
  const missed = found === "failed" ? 0 : stops.filter((s) => !found.onRoad.has(s.id)).length;

  function show() {
    if (!shell || !n) return;
    if (shell.isSheet && shell.sheet === "full") shell.setSheet("half");
    const all = [...on, ...off];
    const lon = all.map((c) => c[0]), lat = all.map((c) => c[1]);
    const box: Bounds = [Math.min(...lon) - 0.01, Math.min(...lat) - 0.01, Math.max(...lon) + 0.01, Math.max(...lat) + 0.01];
    shell.fitTo(box);
  }

  const these = stops.length === 1 ? "this road" : "these roads";
  // With the way between known, the two kinds are counted apart, each with its mark on the map.
  const split = found !== "failed" && between && (between.looking || (way && n > 0));
  return (
    <section className="plan-rows route-cameras" aria-label="License plate cameras">
      <div className="plan-row">
        <CameraIcon />
        <p>
          <b>{found === "failed" ? "Couldn't check for cameras" : `${n || "No"} license plate ${n === 1 ? "camera" : "cameras"}`}</b>
          {!split && (
            <span className="fine">
              {found === "failed" ? "Check your connection and open it again." : `${n ? "Along" : "Mapped along"} ${these}${way ? " or between them" : ""}`}
              {missed > 0 && `. ${missed} ${missed === 1 ? "road" : "roads"} couldn't be checked.`}
            </span>
          )}
        </p>
        {n > 0 && shell && <button type="button" className="button ghost" aria-label="Show the cameras on the map" onClick={show}>Show</button>}
        {split && (
          <ul className="camera-split" aria-live="polite">
            <li><i className="cam-mark" aria-hidden="true" />{on.length || "None"} on your roads{missed > 0 && ` (${missed} couldn't be checked)`}</li>
            <li><i className="cam-mark ring" aria-hidden="true" />{way ? `${off.length || "None"} between them` : "Checking between them..."}</li>
          </ul>
        )}
        {found !== "failed" && (
          <p className="fine about-count">
            {way ? "The drive to your first road isn't checked."
              : between?.now === "failed" ? "Couldn't check the drive between roads."
              : between?.looking ? "The drive to your first road isn't checked."
              : stops.length === 1 ? "The drive to it isn't checked." : "The drive to and between roads isn't checked."}{" "}
            Volunteers map these with <a href="https://deflock.org" target="_blank" rel="noopener noreferrer">DeFlock</a>, so some may be missing.
            {way && <> Way between roads: &copy; <a href="https://openrouteservice.org" target="_blank" rel="noopener noreferrer">openrouteservice</a> by HeiGIT.</>}
          </p>
        )}
      </div>
    </section>
  );
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** In the directions: go around the cameras between the roads. Only there when there are some; the ones on the roads themselves stay. */
export function GoAround({ between }: { between: BetweenRoads }) {
  const { now, wanted, setWanted, around } = between;
  if (!now || now === "failed" || !now.cameras.length) return null;
  const n = now.cameras.length;
  let says = "";
  if (wanted && !around) says = "Finding a way around...";
  else if (around === "none") says = `Couldn't find a way around ${n === 1 ? "it" : "them"}, so the directions are the same.`;
  else if (around) {
    const past = n - around.cameras.length;
    const more = Math.round(around.way.minutes - now.way.minutes);
    const held = [...around.via.values()].flat().length;
    says = `${around.cameras.length ? `Passes ${around.cameras.length} instead of ${n}.` : n === 1 ? "Misses it." : `Misses all ${n}.`} ${more > 0 ? `Adds about ${minutes(more)} and` : "Adds"} ${count(held, "stop")} to clear. Your maps app picks the final way, so check it before you go.`;
    if (past <= 0) says = "";
  }
  return (
    <div className="go-around">
      <label className="check">
        <input type="checkbox" checked={wanted} onChange={(e) => setWanted(e.target.checked)} />
        <span>Go around the {n === 1 ? "camera" : `${n} cameras`} between roads</span>
      </label>
      <p className="fine" role="status">{says}</p>
    </div>
  );
}
