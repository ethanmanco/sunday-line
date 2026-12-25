"use client";

import { useEffect, useState } from "react";
import { WarningIcon } from "@/components/ActionIcons";
import { alertWhen, placesAsk, type RoadAlert } from "@/lib/roadWeather";

/** Alerts shown before the rest are only counted. */
const SHOWN = 3;

/**
 * Weather alerts where these roads are (plan 137): nothing to turn on, and
 * nothing here at all when there are none, or no signal. `points`: a place on
 * each road. `numbered`: a route, so each alert says which roads it covers.
 */
export default function RoadWeather({ points, numbered }: { points: [number, number][]; numbered?: boolean }) {
  const ask = placesAsk(points);
  const [got, setGot] = useState<{ ask: string; alerts: RoadAlert[] } | null>(null);
  useEffect(() => {
    if (!ask) return;
    const work = new AbortController();
    fetch(`/api/weather?at=${ask}`, { signal: work.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { alerts: RoadAlert[] } | null) => d && setGot({ ask, alerts: d.alerts }))
      .catch(() => {});
    return () => work.abort();
  }, [ask]);
  const alerts = got?.ask === ask ? got.alerts : [];
  if (!alerts.length) return null;
  const places = ask.split(";");
  const covers = (a: RoadAlert) => {
    if (!numbered || places.length < 2) return "";
    if (a.at.length === places.length) return "All roads";
    const n = a.at.map((i) => i + 1).sort((x, y) => x - y);
    return n.length === 1 ? `Road ${n[0]}` : `Roads ${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
  };
  const [lat, lon] = places[alerts[0].at[0]].split(",");
  return (
    <section className="road-weather" aria-label="Weather alerts">
      <WarningIcon />
      <ul>
        {alerts.slice(0, SHOWN).map((a) => (
          <li key={a.event}><b>{a.event}</b> <span className="fine">{[alertWhen(a), covers(a)].filter(Boolean).join(" · ")}</span></li>
        ))}
      </ul>
      <p className="fine">
        {alerts.length > SHOWN && `${alerts.length - SHOWN} more. `}
        <a href={`https://forecast.weather.gov/MapClick.php?lat=${lat}&lon=${lon}`} target="_blank" rel="noopener noreferrer">National Weather Service</a>
      </p>
    </section>
  );
}
