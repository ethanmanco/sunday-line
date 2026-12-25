"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CloseIcon } from "./ActionIcons";
import { useSwipeAway } from "./useSwipeAway";
import { useUnderTop } from "./useUnderTop";
import { isRare, nightDate, nightOf, skyNext, skyTonight, type LL, type SkyEvent, type Storm } from "@/lib/sky";
import { cloudText, type Clouds } from "@/lib/skyForecast";
import { SKY_ART, SKY_KEY } from "@/lib/skyIcons";
import { getCountClient } from "@/lib/supabase";
import { countingAllowed } from "@/lib/viewCount";

/** How long the pill stays before it goes by itself, and how long away counts as opening the app again. */
const STAY_MS = 12_000;
const AWAY_MS = 5 * 60_000;

/** "?sky=2027-01-03T21:00" shows another night, to look at this before there's something on. */
const testTime = () => (typeof window === "undefined" ? NaN : Date.parse(new URLSearchParams(window.location.search).get("sky") ?? ""));

export function SkyIcon({ kind, size }: { kind: SkyEvent["kind"]; size: number }) {
  return <svg viewBox="0 0 48 48" width={size} height={size} fill="none" aria-hidden="true" dangerouslySetInnerHTML={{ __html: SKY_ART[kind] }} />;
}

/**
 * What's in the sky tonight where the map is (plan 139): a pill when the app
 * opens, and its card. On a computer MapShell has a button for the card too, as
 * long as something is on (`onTop`).
 */
export default function Tonight({ center, pill, up, open, onOpen, onTop, onDark }: {
  center: LL;
  /** The home map with nothing else going on: room for the pill. */
  pill: boolean;
  up: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  onTop: (e: SkyEvent | null) => void;
  /** Shows the good roads in the dark places near here. */
  onDark: () => void;
}) {
  const [now, setNow] = useState(() => testTime() || Date.now());
  const [storm, setStorm] = useState<Storm>([]);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const test = testTime();
    const work = new AbortController();
    const ask = () => fetch("/api/sky", { signal: work.signal }).then((r) => (r.ok ? r.json() : null)).then((d: { storm: Storm } | null) => d && setStorm(d.storm)).catch(() => {});
    if (!test) ask();
    const every = setInterval(() => !testTime() && setNow(Date.now()), 5 * 60_000);
    let left = 0;
    const seen = () => {
      if (document.hidden) left = Date.now();
      else if (left && Date.now() - left > AWAY_MS) {
        // Back after a while, like opening it again.
        if (!test) { setNow(Date.now()); ask(); }
        setGone(false);
      }
    };
    document.addEventListener("visibilitychange", seen);
    return () => {
      work.abort();
      clearInterval(every);
      document.removeEventListener("visibilitychange", seen);
    };
  }, []);

  // Half a degree is near enough, and a small move of the map changes nothing.
  const lon = Math.round(center[0] * 2) / 2, lat = Math.round(center[1] * 2) / 2;
  const events = useMemo(() => skyTonight(now, [lon, lat], storm), [now, lon, lat, storm]);
  const top = events[0] && isRare(events[0]) ? events[0] : null;
  const kind = events[0]?.kind ?? "";
  useEffect(() => {
    onTop(top);
  }, [top, onTop]);
  useEffect(() => {
    if (testTime()) return;
    try {
      localStorage.setItem(SKY_KEY, `${nightDate(nightOf(now, lon), lon)}|${kind}`);
    } catch {
      // The loading screen has its own list.
    }
  }, [now, lon, kind]);

  const show = pill && !open && !gone && top;
  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => setGone(true), STAY_MS);
    return () => clearTimeout(t);
  }, [show]);
  function tap() {
    setGone(true);
    onOpen(true);
  }

  if (open && top) return <SkyCard events={events} now={now} at={[lon, lat]} up={up} onClose={() => onOpen(false)} onDark={onDark} />;
  return show ? <Pill event={show} onTap={tap} onGone={() => setGone(true)} /> : null;
}

function Pill({ event, onTap, onGone }: { event: SkyEvent; onTap: () => void; onGone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const swipe = useSwipeAway(box, onGone);
  const top = useUnderTop(box, true);
  return (
    <div ref={box} className="sky-pill" style={top === null ? undefined : { top }} {...swipe}>
      <button type="button" className="map-chip" onClick={onTap}><SkyIcon kind={event.kind} size={22} />{event.short}</button>
    </div>
  );
}

function SkyCard({ events, now, at, up, onClose, onDark }: { events: SkyEvent[]; now: number; at: LL; up: boolean; onClose: () => void; onDark: () => void }) {
  const card = useRef<HTMLElement>(null);
  const swipe = useSwipeAway(card, onClose);
  const top = useUnderTop(card, up);
  const [e, ...rest] = events;
  const [clouds, setClouds] = useState<Clouds | null>(null);
  const [lon, lat] = at.map(Math.round);
  useEffect(() => {
    const work = new AbortController();
    fetch(`/api/sky?at=${lat},${lon}`, { signal: work.signal })
      .then((r) => (r.ok ? r.json() : { clouds: [] }))
      .then((d: { clouds: Clouds }) => setClouds(d.clouds))
      .catch(() => !work.signal.aborted && setClouds([]));
    return () => work.abort();
  }, [lat, lon]);
  useEffect(() => {
    // One more on a daily total, as for a page: nothing about who.
    if (countingAllowed()) getCountClient()?.rpc("count_view", { p_page: "sky", p_road: null }).then(() => undefined, () => undefined);
  }, []);
  const next = useMemo(() => skyNext(now, at), [now, at[0], at[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const sky = clouds === null ? "..." : cloudText(clouds, e.from, e.to);
  // The map can be hours away from here.
  const away = Math.abs(at[0] / 15 + new Date(now).getTimezoneOffset() / 60) > 2;
  const dark = e.kind === "meteor" || e.kind === "aurora";
  return (
    <section ref={card} className={`hu-card camera-card sky-card${up ? " up" : ""}`} style={top === null ? undefined : { top }} aria-label={e.name} {...swipe}>
      <button type="button" className="hu-close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
      <p className="hu-title"><span className="sky-mark"><SkyIcon kind={e.kind} size={26} /></span><b>{e.name}</b></p>
      <dl>{[...e.facts, ...(sky ? [["Clouds", sky]] : [])].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="fine">{e.note}{dark && " Park somewhere legal and well off the road."}{away && " Times are on your clock."}</p>
      {dark && <p className="row"><button type="button" className="button small" onClick={onDark}>Roads away from town</button></p>}
      {(rest.length > 0 || next) && (
        <p className="fine sky-next">
          {rest.length > 0 && `Also tonight: ${rest.map((x) => x.name.toLowerCase()).join(", ")}. `}
          {next && `Next: ${next.name}, ${new Date(next.at).toLocaleDateString("en-US", { month: "long", day: "numeric" })}.`}
        </p>
      )}
    </section>
  );
}
