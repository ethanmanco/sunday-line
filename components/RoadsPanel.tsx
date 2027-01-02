"use client";

import Link from "next/link";
import SundayLink from "./SundayLink";
import { TRIPS_ON } from "@/lib/config";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import FilterBar from "./FilterBar";
import OfflineRoads from "./OfflineRoads";
import RoadDetail from "./RoadDetail";
import RoadList from "./RoadList";
import SpotDetail from "./spots/SpotDetail";
import { holidayOn } from "@/lib/holiday";
import { useMapShell } from "@/lib/mapShell";
import { badgeKey, shortLast } from "@/lib/roads";
import { decodePolyline } from "@/lib/polyline";
import type { RoadMore } from "@/lib/roadPage";
import type { Road } from "@/lib/types";

function roadIdFromPath(path: string): string | null {
  const m = path.match(/^\/road\/([A-Za-z0-9_-]+)\/?$/);
  return m ? m[1] : null;
}

/** The home page's panel: filters and the list, or one road's details. */
export default function RoadsPanel({ initialRoadId, initialRoad, more }: { initialRoadId?: string; initialRoad?: Road; more?: RoadMore | null }) {
  const shell = useMapShell()!;
  const router = useRouter();
  const opened = useRef(false);
  const linked = useMemo(() => initialRoad && { ...initialRoad, coords: decodePolyline(initialRoad.line) }, [initialRoad]);
  // Until the map has the linked road, the page shows it itself: it's in the
  // page as sent, so it's there before any script or download.
  const [arriving, setArriving] = useState(Boolean(linked));

  // Around Christmas the way to the trip page names the drive (plan 158). After arrival: the server's day isn't theirs.
  const [going, setGoing] = useState("Going somewhere?");
  useEffect(() => {
    const h = holidayOn(Date.now());
    if (h) setGoing(h.title);
  }, []);

  // A road opened from a link. The map applies members' accepted checks
  // (private, gravel, paved...) when they load, as to any road (11.78).
  useEffect(() => {
    if (opened.current || !initialRoadId) return;
    opened.current = true;
    if (linked) shell.addRoad(linked);
    else shell.selectRoad(initialRoadId);
    setArriving(false);
  }, [initialRoadId, linked, shell]);

  // A link like /?spot=<id> opens the map on that spot.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("spot");
    if (id && /^[0-9a-f-]{36}$/.test(id)) shell.focusSpot(id);
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Phones start on the map, with the list a tap away.
  useEffect(() => {
    if (!initialRoadId) shell.setSheet("closed");
    shell.setPanelWide(false);
    // On arrival only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Attached once: Next.js re-renders during the back step, and a listener
  // swapped out mid-event would miss it. The ref always has the latest shell.
  const shellRef = useRef(shell);
  shellRef.current = shell;
  useEffect(() => {
    const onPop = () => {
      const sh = shellRef.current;
      const id = roadIdFromPath(window.location.pathname);
      const spot = new URLSearchParams(window.location.search).get("spot");
      if (id) sh.selectRoad(id);
      else if (spot && /^[0-9a-f-]{36}$/.test(spot)) sh.focusSpot(spot);
      else {
        sh.closeSpot();
        sh.closeRoad();
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && shell.selectedSpotId) shell.closeSpot();
      else if (e.key === "Escape" && shell.selectedId) shell.closeRoad();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shell]);

  if (arriving && linked) {
    return (
      <RoadDetail road={linked} units={shell.region?.units ?? "imperial"} origin={shell.origin} originName={shell.originName}
        onClose={shell.showAllRoads} more={more} />
    );
  }
  if (!shell.region) return <p className="empty">Loading roads...</p>;
  if (shell.selectedSpot) {
    const sp = shell.selectedSpot;
    return (
      <SpotDetail spot={sp} road={shell.spotRoad(sp.id)} units={shell.region.units} origin={shell.origin}
        originName={shell.originName} onClose={shell.showAllRoads} />
    );
  }
  const selected = shell.selectedId ? shell.byId.get(shell.selectedId) ?? null : null;
  if (selected?.light && !selected.whole) {
    // Its full square didn't load (weak signal): say so rather than show half a road (11.81).
    return (
      <div className="empty" role="alert">
        <p>Couldn&apos;t load {selected.name}. Check your connection and try again.</p>
        <p>
          <button type="button" className="chip" onClick={() => shell.selectRoad(selected.id)}>Try again</button>{" "}
          <button type="button" className="chip" onClick={shell.showAllRoads}>All roads</button>
        </p>
      </div>
    );
  }
  if (selected) {
    const back = shell.backTo?.ids.includes(selected.id) ? shell.backTo : null;
    return (
      <RoadDetail road={selected} units={shell.region.units} origin={shell.origin} originName={shell.originName}
        onClose={back ? () => router.push(back.href) : shell.showAllRoads} backLabel={back?.title} more={selected.id === initialRoadId ? more : null} />
    );
  }
  return (
    <>
      {/* Side by side (plan 142). Zoomed out there's no Sunday's line, and the other takes the row. */}
      <div className="sunday-cards">
        <SundayLink as="card" />
        {TRIPS_ON && (
          <Link href="/trip" prefetch={false} className="sunday-card">
            <b>{going}</b>
            <span className="fine">Good roads on the way</span>
          </Link>
        )}
      </div>
      <OfflineRoads />
      <FilterBar />
      <div className="list-scroll">
        <RoadList
          items={shell.items}
          resetKey={JSON.stringify(shell.filters)}
          shortLast={shortLast(shell.filters.sort)}
          view={shell.filters.view}
          scoreKey={badgeKey(shell.filters.view)}
          sort={shell.filters.sort}
          units={shell.region.units}
          origin={shell.origin}
          onSelect={shell.selectRoad}
          onSpot={shell.focusSpot}
          onHover={shell.setHoverId}
        />
      </div>
    </>
  );
}
