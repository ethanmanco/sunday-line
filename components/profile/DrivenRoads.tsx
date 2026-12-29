"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMapShell } from "@/lib/mapShell";
import { roadNames, roadsById } from "@/lib/roadData";
import { ratedSpots, type RatedSpot } from "@/lib/spotRatings";
import { routeOnMap, stopFor } from "@/lib/dayRoute";
import { useOpenTappedRoad } from "@/lib/useOpenTappedRoad";

export interface Driven {
  road_id: string;
  driven_at: string;
}

const PAGE = 60;

/**
 * The Driven tab on a profile (11.88): roads their reviews say they drove,
 * newest first, and a way to see them on the map.
 */
export default function DrivenRoads({ driven, isMe, name }: { driven: Driven[]; isMe: boolean; name: string }) {
  const shell = useMapShell();
  const [shown, setShown] = useState(PAGE);
  const [names, setNames] = useState<Record<string, string>>({});
  // Roads that aren't scored ones, rated from the public map (plan 73).
  const [spots, setSpots] = useState<Record<string, RatedSpot>>({});
  const [onMap, setOnMap] = useState<"no" | "loading" | "yes">("no");

  useEffect(() => {
    const need = driven.slice(0, shown).map((d) => d.road_id).filter((id) => !names[id]);
    if (!need.length) return;
    roadNames(need).then(async (n) => {
      setNames((x) => ({ ...x, ...n }));
      const s = await ratedSpots(need.filter((id) => !n[id]));
      if (Object.keys(s).length) setSpots((x) => ({ ...x, ...s }));
    });
    // When more rows show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driven, shown]);

  // Still on this page: its roads can take a while to load, and must not land on the next one's map.
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  useOpenTappedRoad(driven.map((d) => d.road_id));

  if (!driven.length) {
    return (
      <p className="fine">
        {isMe
          ? "Roads you review with “I’ve done it” ticked show up here."
          : `No roads done yet.`}
      </p>
    );
  }

  async function showOnMap() {
    if (!shell) return;
    setOnMap("loading");
    // The 40 most recent: each needs its road square.
    const roads = await roadsById(driven.slice(0, 40).map((d) => d.road_id));
    if (!here.current) return;
    const list = Object.values(roads);
    shell.setOverlay({ title: `${name}'s roads`, spots: routeOnMap(list.map((r) => stopFor(r)), false) });
    setOnMap("yes");
  }

  return (
    <>
      <p className="fine">
        {driven.length} {driven.length === 1 ? "road" : "roads"} done, from {isMe ? "your" : "their"} reviews.{" "}
        {shell && (
          <button type="button" className="link" onClick={showOnMap} disabled={onMap === "loading"}>
            {onMap === "loading" ? "Loading..." : onMap === "yes" ? "On the map" : "Show on the map"}
          </button>
        )}
      </p>
      <ul className="driven-roads">
        {driven.slice(0, shown).map((d) => (
          <li key={d.road_id}>
            <Link href={spots[d.road_id] ? `/?spot=${spots[d.road_id].id}` : `/road/${d.road_id}`}>{names[d.road_id] ?? spots[d.road_id]?.name ?? "A road"}</Link>
            <span className="fine">{new Date(d.driven_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span>
          </li>
        ))}
      </ul>
      {driven.length > shown && <button type="button" className="link" onClick={() => setShown(shown + PAGE)}>Show more</button>}
    </>
  );
}
