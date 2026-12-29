"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import RouteCameras, { camerasOn, GoAround, useBetweenRoads, useRouteCameras, viaOf } from "@/components/RouteCameras";
import RouteMaps, { RouteGo } from "@/components/RouteMaps";
import RoadWeather from "@/components/RoadWeather";
import SkyLine from "@/components/SkyLine";
import { FlipIcon, GripIcon, OfflineIcon, RouteIcon, TrashIcon } from "@/components/ActionIcons";
import { useDragOrder } from "@/components/useDragOrder";
import { usePageOnMap } from "@/lib/usePageOnMap";
import { appleParts, bestOrder, getRoute, getStopsPerRoad, googleParts, middle, moveStop, routeMiles, routeOnMap, setRoute, setStopsPerRoad, type RouteStop, type StopsPerRoad } from "@/lib/dayRoute";
import { addedRoads } from "@/lib/addedRoadsLoad";
import { keepOffline, isKept, offlineSupported } from "@/lib/offline";
import { loadCell } from "@/lib/roadData";
import { useOpenTappedRoad } from "@/lib/useOpenTappedRoad";
import { ask } from "@/lib/ask";
import { TRIPS_ON } from "@/lib/config";

/**
 * The day route (11.85): the roads picked for a day, in order, with one set of
 * directions for your own maps app. Kept on this device.
 */
export default function DayRoute() {
  const [stops, setStops] = useState<RouteStop[]>([]);
  const [saving, setSaving] = useState<string | null>(null);
  const [canKeep, setCanKeep] = useState(false);
  const [per, setPer] = useState<StopsPerRoad>("one");
  const onMap = useMemo(() => routeOnMap(stops), [stops]);
  const places = useMemo(() => stops.map(middle), [stops]);
  const shell = usePageOnMap(stops.length ? "Day route" : null, stops.length ? onMap : null);
  const cameras = useRouteCameras(stops);
  const between = useBetweenRoads(stops, per, cameras);

  useEffect(() => {
    const update = () => setStops(getRoute());
    update();
    setCanKeep(offlineSupported());
    setPer(getStopsPerRoad());
    window.addEventListener("sl-route", update);
    return () => window.removeEventListener("sl-route", update);
  }, []);

  useOpenTappedRoad(stops.map((s) => s.id));

  const save = (list: RouteStop[]) => {
    setStops(list);
    setRoute(list);
  };
  const list = useRef<HTMLOListElement>(null);
  const [moved, setMoved] = useState("");
  function move(from: number, to: number) {
    if (to < 0 || to >= stops.length) return;
    setMoved(`${stops[from].name} is now ${to + 1} of ${stops.length}.`);
    save(moveStop(stops, from, to - from));
  }
  const drag = useDragOrder(list, move);
  const miles = routeMiles(stops);
  const via = viaOf(between);
  const parts = googleParts(stops, null, per, via);

  async function keepAll() {
    for (const s of stops) {
      if (isKept(s.id)) continue;
      setSaving(`Saving ${s.name} for offline...`);
      try {
        // One someone added isn't in a square (plan 134).
        const road = (s.cell ? await loadCell(s.cell) : await addedRoads.get()).find((r) => r.id === s.id);
        if (road) await keepOffline({ road }, () => {});
      } catch {
        setSaving(`Couldn't save ${s.name}. Check your connection and try again.`);
        return;
      }
    }
    setSaving("Every road on the route is kept on this device.");
  }

  return (
    <div className="page narrow day-route">
      <h1>Day route</h1>
      {stops.length === 0 ? (
        <>
          <p>
            Pick roads for a day of driving: on any road, tap <b>Add to day route</b>. They line up here in a short
            order, with directions for your own maps app.
          </p>
          <p><Link href="/">Find roads</Link></p>
          {TRIPS_ON && <p><Link href="/trip">Going somewhere? Find good roads along the way</Link></p>}
        </>
      ) : (
        <>
          <p className="fine">
            {stops.length} {stops.length === 1 ? "road" : "roads"}, {Math.round(miles.roads)} mi on them
            {stops.length > 1 && `, about ${Math.round(miles.between)} mi apart in a straight line (more by road)`}.
            Plan it before you go.
          </p>
          <SkyLine at={places[0]} />
          <RoadWeather numbered points={places} />
          <ol className="route-stops" ref={list}>
            {stops.map((s, i) => (
              <li key={s.id}>
                <span className="route-num" aria-hidden="true">{i + 1}</span>
                <button type="button" className="route-name" onClick={() => shell?.selectRoad(s.id)}>
                  <b>{s.name}</b>
                  <span className="fine">
                    {[s.near && `Near ${s.near}`, s.state, `${s.miles.toFixed(1)}\u00a0mi`, s.oneWay ? "one-way" : s.reversed ? "driven end to start" : null, camerasOn(cameras, s.id)].filter(Boolean).join(" · ")}
                  </span>
                </button>
                <span className="route-tools">
                  {!s.oneWay && <button type="button" className="round-tool" aria-label={`Drive ${s.name} the other way`} title="Drive it the other way" aria-pressed={Boolean(s.reversed)}
                    onClick={() => save(stops.map((x, k) => (k === i ? { ...x, reversed: !x.reversed } : x)))}><FlipIcon /></button>}
                  <button type="button" className="round-tool danger" aria-label={`Remove ${s.name}`} title="Remove" onClick={() => save(stops.filter((x) => x.id !== s.id))}><TrashIcon /></button>
                  {stops.length > 1 && (
                    <>
                      <button type="button" className="route-grip" data-no-sheet-drag title="Drag to reorder" aria-label={`Reorder ${s.name}, ${i + 1} of ${stops.length}. Drag it, or press the up and down arrow keys.`}
                        onPointerDown={(e) => drag(e, i)}
                        onKeyDown={(e) => {
                          const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
                          if (!by) return;
                          e.preventDefault();
                          move(i, i + by);
                        }}><GripIcon /></button>
                      {/* A screen reader on a phone has no arrow keys and can't drag. */}
                      {i > 0 && <button type="button" tabIndex={-1} className="visually-hidden" onClick={() => move(i, i - 1)}>Move {s.name} up</button>}
                      {i < stops.length - 1 && <button type="button" tabIndex={-1} className="visually-hidden" onClick={() => move(i, i + 1)}>Move {s.name} down</button>}
                    </>
                  )}
                </span>
              </li>
            ))}
          </ol>
          <span className="visually-hidden" aria-live="polite">{moved}</span>
          <div className="route-acts">
            {stops.length > 1 && (
              <button type="button" aria-label={`Shortest order${shell?.usingMyLocation ? ` from ${shell.originName}` : ""}`}
                onClick={() => save(bestOrder(stops, shell?.usingMyLocation ? shell.origin : null))}><RouteIcon />Shortest order</button>
            )}
            {canKeep && <button type="button" aria-label="Keep every road offline" onClick={keepAll}><OfflineIcon />Keep offline</button>}
            <button type="button" className="danger" aria-label="Clear the route"
              onClick={async () => { if (await ask("Clear the whole day route?", "Clear", { danger: true })) save([]); }}><TrashIcon size={20} />Clear</button>
          </div>
          {saving && <p className="fine" role="status">{saving}</p>}
          {TRIPS_ON && <p><Link href="/trip">Going somewhere? Find good roads along the way</Link></p>}
          <RouteCameras found={cameras} stops={stops} between={between} />
          <RouteGo about="The whole route, from wherever you are">
            <div className="go-ends" role="group" aria-label="Stops in your maps app">
              {([["one", "One stop a road"], ["ends", "Both ends"]] as [StopsPerRoad, string][]).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={per === k} onClick={() => { setPer(k); setStopsPerRoad(k); }}>{label}</button>
              ))}
            </div>
            <p className="fine">
              {per === "one"
                ? "Fewer stops to clear. Your maps app picks the way on and off each road."
                : "Drives every road end to end, with twice the stops to clear."}
              {parts.length > 1 && ` One link holds ${via ? "ten stops" : per === "one" ? "nine roads" : "five roads"}, so it comes in parts.`}
            </p>
            <GoAround between={between} />
            <RouteMaps google={parts} apple={appleParts(stops, null, per, via)} bare waiting={between.wanted && !between.around} />
            <p className="fine about-go">Apple Maps needs iOS 18.4 or later. For Waze, open a road and use its own directions.</p>
          </RouteGo>
        </>
      )}
    </div>
  );
}
