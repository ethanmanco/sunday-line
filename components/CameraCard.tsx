"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CameraIcon, CloseIcon } from "./ActionIcons";
import { cameraDetails, facing, monthText } from "@/lib/cameraInfo";
import { deflockLink } from "@/lib/cameras";
import { useSwipeAway } from "./useSwipeAway";

type Details = Awaited<ReturnType<typeof cameraDetails>>;

const each = (list: string[]) => [...new Set(list.filter(Boolean))].join(", ");

/** Between the card and the controls above it: the same as from the Overall box to the list. */
const GAP = 10;

/**
 * A license plate camera someone tapped on the map (plan 131). `up`: under the
 * search and whatever pills are there, on a computer or with a page open on a
 * phone. Otherwise it takes the bottom of the phone, in place of the road cards.
 */
export default function CameraCard({ at, up, onClose }: { at: [number, number]; up: boolean; onClose: () => void }) {
  const [d, setD] = useState<Details | null>(null);
  const [lon, lat] = at;
  const card = useRef<HTMLElement>(null);
  const swipe = useSwipeAway(card, onClose);
  const [top, setTop] = useState<number | null>(null);
  useLayoutEffect(() => {
    const map = card.current?.parentElement;
    if (!up || !map) return setTop(null);
    const place = () => {
      const from = map.getBoundingClientRect().top;
      const bars = [...map.querySelectorAll(":scope > .map-top-left > *, :scope > .map-top-left .map-top-chips > *, :scope > .app-bar > *")];
      setTop(bars.reduce((low, el) => (el.matches(".map-top-chips") ? low : Math.max(low, el.getBoundingClientRect().bottom - from)), 0) + GAP);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [up]);
  useEffect(() => {
    let live = true;
    setD(null);
    cameraDetails([lon, lat]).then((x) => live && setD(x));
    return () => {
      live = false;
    };
  }, [lon, lat]);

  const info = d?.info ?? [];
  const many = (d?.count ?? 1) > 1;
  const facts: [string, string][] = !d ? [] : ([
    ["Made by", each(info.map((c) => c.maker))],
    ["Run by", each(info.map((c) => (c.operator === c.maker ? "" : c.operator)))],
    [many ? "Facing" : "Faces", facing(d.faces)],
    ["Zone", each(info.map((c) => c.zone))],
    ["Mounted on", each(info.map((c) => c.mount))],
    ["Last updated", monthText(info.map((c) => c.updated).sort().pop() ?? "")],
  ] as [string, string][]).filter((f) => f[1]);

  return (
    <section ref={card} className={`hu-card camera-card${up ? " up" : ""}`} style={top === null ? undefined : { top }} aria-label="License plate camera" {...swipe}>
      <button type="button" className="hu-close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
      <p className="hu-title"><span className="camera-mark" aria-hidden="true"><CameraIcon /></span><b>{many ? `${d!.count} license plate cameras here` : "License plate camera"}</b></p>
      {!d ? <p className="fine" role="status">Loading...</p> : facts.length > 0 && (
        <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      )}
      <p className="fine">{many ? "They read" : "It reads"} the plates of cars that pass. Mapped by DeFlock volunteers, so a camera may have moved or gone.{d && d.faces.length > 0 && " The light shows the way it looks, not how far it reads."}</p>
      <p className="row">
        <a className="button ghost small" href={deflockLink([lon - 0.004, lat - 0.004, lon + 0.004, lat + 0.004])} target="_blank" rel="noopener noreferrer">DeFlock map</a>
        {info[0] && <a className="button ghost small" href={many ? `https://www.openstreetmap.org/#map=19/${lat}/${lon}` : `https://www.openstreetmap.org/node/${info[0].id}`} target="_blank" rel="noopener noreferrer">OpenStreetMap</a>}
      </p>
    </section>
  );
}
