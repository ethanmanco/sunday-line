"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CloseIcon } from "./ActionIcons";
import { useSwipeAway } from "./useSwipeAway";
import { useNiceWeekend, type Nice } from "./useNiceWeekend";
import { useUnderTop } from "./useUnderTop";
import { TRIPS_ON } from "@/lib/config";
import { holidayOn, type Holiday } from "@/lib/holiday";
import { dayName, skyWord } from "@/lib/niceWeekend";
import { darkness, isRare, nightDate, nightOf, skyNext, skyTonight, type LL, type SkyEvent, type Storm } from "@/lib/sky";
import { cloudText, type Clouds } from "@/lib/skyForecast";
import { HAT_ART, HOME_ART, NICE_ART, SKY_ART, SKY_KEY } from "@/lib/skyIcons";
import { areaFor } from "@/lib/sundayLine";
import { getCountClient } from "@/lib/supabase";
import { countingAllowed } from "@/lib/viewCount";

/** How long the pill stays before it goes by itself, and how long away counts as opening the app again. */
const STAY_MS = 12_000;
const AWAY_MS = 5 * 60_000;

/** "?sky=2027-01-03T21:00" shows another night, to look at this before there's something on. */
const testTime = () => (typeof window === "undefined" ? NaN : Date.parse(new URLSearchParams(window.location.search).get("sky") ?? ""));

/** The holiday drive (plan 158) says so once a day, not at every opening. Only the day is kept, on the device. */
const HOLIDAY_KEY = "sl-holiday";
function holidayLeft(ms: number): Holiday | null {
  const h = TRIPS_ON ? holidayOn(ms) : null;
  try {
    return h && (testTime() || localStorage.getItem(HOLIDAY_KEY) !== new Date(ms).toDateString()) ? h : null;
  } catch {
    return h;
  }
}

const OTHER_ART = { nice: NICE_ART, hat: HAT_ART, home: HOME_ART };
export function SkyIcon({ kind, size }: { kind: SkyEvent["kind"] | keyof typeof OTHER_ART; size: number }) {
  return <svg viewBox="0 0 48 48" width={size} height={size} fill="none" aria-hidden="true" dangerouslySetInnerHTML={{ __html: kind in OTHER_ART ? OTHER_ART[kind as keyof typeof OTHER_ART] : SKY_ART[kind as SkyEvent["kind"]] }} />;
}

/**
 * What's in the sky tonight where the map is (plan 139), or a good weekend for a
 * drive when the sky has nothing rare (plan 141): a pill when the app opens, and
 * its card. Around Christmas the first pill of the day goes to the trip page
 * instead (plan 158). On a computer MapShell has a button for the card too, as
 * long as something is on (`onTop`).
 */
export default function Tonight({ center, close, pill, up, open, onOpen, onTop, onRoads }: {
  center: LL;
  /** Zoomed in enough for "here" to mean a place. */
  close: boolean;
  /** The home map with nothing else going on: room for the pill. */
  pill: boolean;
  up: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  onTop: (e: SkyEvent | Nice | null) => void;
  /** Shows the good roads near here, or the ones in its dark places. */
  onRoads: (dark: boolean) => void;
}) {
  const [now, setNow] = useState(() => testTime() || Date.now());
  const [storm, setStorm] = useState<Storm>([]);
  const [gone, setGone] = useState(false);
  const [holiday, setHoliday] = useState(() => holidayLeft(testTime() || Date.now()));
  const router = useRouter();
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
        setHoliday(holidayLeft(testTime() || Date.now()));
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
  const rare = events[0] && isRare(events[0]) ? events[0] : null;
  const nice = useNiceWeekend(lat, lon, now, close && !rare && !testTime(), open);
  const top = rare ?? nice;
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

  const show = pill && !open && !gone && (holiday ?? rare ?? (nice?.here ? nice : null));
  useEffect(() => {
    if (!show) return;
    if (show === holiday && !testTime()) {
      try {
        localStorage.setItem(HOLIDAY_KEY, new Date().toDateString());
      } catch {
        // It just says so again.
      }
    }
    const t = setTimeout(() => setGone(true), STAY_MS);
    return () => clearTimeout(t);
  }, [show, holiday]);
  function tap() {
    setGone(true);
    if (show && show === holiday) return router.push("/trip");
    onOpen(true);
  }

  if (open && rare) return <SkyCard events={events} now={now} at={[lon, lat]} up={up} onClose={() => onOpen(false)} onDark={() => onRoads(true)} />;
  if (open && nice) return <NiceCard nice={nice} at={[lon, lat]} up={up} onClose={() => onOpen(false)} onRoads={() => onRoads(false)} />;
  return show ? <Pill event={show} onTap={tap} onGone={() => setGone(true)} /> : null;
}

function Pill({ event, onTap, onGone }: { event: SkyEvent | Nice | Holiday; onTap: () => void; onGone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const glass = useRef<HTMLButtonElement>(null);
  const swipe = useSwipeAway(box, onGone, glass);
  const top = useUnderTop(box, true);
  return (
    <div ref={box} className="sky-pill" style={top === null ? undefined : { top }} {...swipe}>
      <button ref={glass} type="button" className="map-chip" onClick={onTap}><SkyIcon kind={event.kind} size={22} />{event.short}</button>
    </div>
  );
}

/** One more on a daily total when a card opens, as for a page: nothing about who. */
function useCounted(page: "sky" | "weekend") {
  useEffect(() => {
    if (countingAllowed()) getCountClient()?.rpc("count_view", { p_page: page, p_road: null }).then(() => undefined, () => undefined);
  }, [page]);
}

function NiceCard({ nice, at, up, onClose, onRoads }: { nice: Nice; at: LL; up: boolean; onClose: () => void; onRoads: () => void }) {
  const card = useRef<HTMLElement>(null);
  const swipe = useSwipeAway(card, onClose);
  const top = useUnderTop(card, up);
  useCounted("weekend");
  const { days } = nice;
  const rain = Math.max(...days.map((d) => d.rain));
  const sunset = useMemo(() => {
    const noon = Date.parse(`${days[0].date}T12:00Z`) - (at[0] / 15) * 3_600_000;
    return darkness(noon, at, -0.8)?.[0];
  }, [days, at[0], at[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const facts: [string, string][] = [
    ...days.map((d): [string, string] => [dayName(d.date), `${d.high}\u00b0, ${skyWord(d.cloud)}`]),
    ["Chance of rain", rain < 5 ? "None" : `${days.length > 1 ? "Up to " : ""}${rain}%`],
    ...(sunset ? [["Sunset", `About ${new Date(sunset).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`] as [string, string]] : []),
  ];
  return (
    <section ref={card} className={`hu-card camera-card sky-card${up ? " up" : ""}`} style={top === null ? undefined : { top }} aria-label={nice.short} {...swipe}>
      <button type="button" className="hu-close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
      <p className="hu-title"><span className="sky-mark"><SkyIcon kind="nice" size={26} /></span><b>{nice.short}</b></p>
      <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="fine">The first nice weekend here in over two weeks.</p>
      <p className="row">
        <button type="button" className="button small" onClick={onRoads}>Good roads nearby</button>
        <Link className="button ghost small" href={`/sunday?area=${areaFor(at)}`} onClick={onClose}>This Sunday&apos;s line</Link>
      </p>
      <p className="fine sky-next">Forecast: National Weather Service</p>
    </section>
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
  useCounted("sky");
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
