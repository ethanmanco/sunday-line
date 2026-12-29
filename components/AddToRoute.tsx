"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { addToRoute, getRoute, inRoute, MAX_STOPS, removeFromRoute } from "@/lib/dayRoute";
import { CheckIcon, NextIcon, PlusIcon } from "./ActionIcons";
import type { RoadOnMap } from "@/lib/roadData";

/** "Add to day route" on a road's page (11.85). */
export default function AddToRoute({ road }: { road: RoadOnMap }) {
  const [added, setAdded] = useState(false);
  const [count, setCount] = useState(0);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const update = () => {
      setAdded(inRoute(road.id));
      setCount(getRoute().length);
    };
    update();
    setFull(false);
    window.addEventListener("sl-route", update);
    return () => window.removeEventListener("sl-route", update);
  }, [road.id]);
  if (road.light) return null;
  return (
    <div className="route-add">
      <button type="button" className="go-line" aria-pressed={added}
        onClick={() => (added ? removeFromRoute(road.id) : setFull(!addToRoute(road)))}>
        <span>{added ? "In your day route (remove)" : "Add to day route"}</span>
        {added ? <CheckIcon /> : <PlusIcon />}
      </button>
      {count > 0 && <Link className="go-line" href="/route"><span>See your day route ({count})</span><NextIcon /></Link>}
      {full && <p className="fine">A day route holds {MAX_STOPS} roads.</p>}
    </div>
  );
}
