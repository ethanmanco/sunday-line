"use client";

import { useEffect, useRef } from "react";
import { useMapHover, useMapShell, type ListItem } from "@/lib/mapShell";
import { lengthText, milesText, scoreColor, scoreInk, trafficCount, trafficShort } from "@/lib/roads";
import { spotLabel } from "@/lib/spots";
import { SpotMark } from "./RoadList";
import { useTouchSheetDrag, type SheetDrag } from "./shell/useSheetDrag";
import { END_SIGN_MIN } from "@/lib/eggs";
import { reducedMotion } from "@/lib/sheetMotion";

/**
 * Phones: what's in view as one-line pills along the bottom of the map (plan 26):
 * roads and spots, in the list's order. Swiping lights up each one; tapping opens it.
 */

/** Which pill sits at the start of the row. Pills differ in width, so measure each one. */
function pillAt(el: HTMLDivElement): number {
  const pills = el.children;
  if (!pills.length) return 0;
  if (el.scrollLeft >= el.scrollWidth - el.clientWidth - 2 && el.scrollLeft > 0) return pills.length - 1;
  const start = (pills[0] as HTMLElement).offsetLeft;
  let best = 0;
  let gap = Infinity;
  for (let i = 0; i < pills.length; i++) {
    const d = Math.abs((pills[i] as HTMLElement).offsetLeft - start - el.scrollLeft);
    if (d < gap) { gap = d; best = i; }
  }
  return best;
}
export default function ItemCards({ items, scoreKey, units, drag, onList }: {
  items: ListItem[];
  scoreKey: "overall" | "scenic" | "twisty";
  units: "imperial" | "metric";
  /** Pulling the pills up opens the list (plan 27). */
  drag: SheetDrag;
  /** The same for keyboards and screen readers (plan 40: the List pill is gone). */
  onList: () => void;
}) {
  const shell = useMapShell();
  const strip = useRef<HTMLDivElement>(null);
  useTouchSheetDrag(strip, drag, items.length > 0, { down: false, up: () => true });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Which card was last lit; null until someone swipes (cards appearing don't light the first one).
  const last = useRef<number | null>(null);

  // The map moved and the cards changed while one was lit (plan 50): a road still
  // in view stays lit, and its card slides under the thumb; a road gone from view
  // hands the light to the best road now in view, at the start of the row.
  const hoverId = useMapHover();
  useEffect(() => {
    if (!shell || !hoverId) return;
    const el = strip.current;
    let idx = items.findIndex((it) => it.kind === "road" && it.road.id === hoverId);
    if (idx < 0) idx = items.findIndex((it) => it.kind === "road");
    const it = idx < 0 ? null : items[idx];
    if (!it || it.kind !== "road") {
      shell.setHoverId(null);
      last.current = null;
      return;
    }
    last.current = idx;
    if (it.road.id !== hoverId) shell.setHoverId(it.road.id);
    if (el && pillAt(el) !== idx) {
      const pills = el.children;
      const left = (pills[idx] as HTMLElement).offsetLeft - (pills[0] as HTMLElement).offsetLeft;
      el.scrollTo({ left, behavior: reducedMotion() ? "auto" : "smooth" });
    }
    // Only when what's in view changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  if (!shell || !items.length) return null;

  function onScroll() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const el = strip.current;
      if (!el) return;
      const idx = Math.min(items.length - 1, pillAt(el));
      if (last.current === null && idx === 0) return;
      last.current = idx;
      const it = items[idx];
      shell!.setHoverId(it?.kind === "road" ? it.road.id : null);
    }, 120);
  }

  return (
    <>
    {/* Outside the strip: pillAt counts the strip's children. */}
    <button type="button" className="visually-hidden" onClick={onList}>Open the list</button>
    <div ref={strip} className="road-cards" onScroll={onScroll} aria-label="What's in view. Pull up for the list.">
      {items.map((it, i) => {
        if (it.kind === "road") {
          const r = it.road;
          const s = r.scores[scoreKey];
          // Like the list's rows: Low traffic shows the count (plan 174).
          const n = trafficCount(r);
          const says = shell.filters.sort !== "traffic" ? `Twisty ${r.scores.twisty}` : n === null ? "no traffic count" : `${trafficShort(n)} cars a day`;
          return (
            <button
              key={r.id}
              type="button"
              className={`road-card${r.id === hoverId ? " on" : ""}`}
              aria-label={`${i + 1}. ${r.name}. Score ${s}, ${says}, ${lengthText(r, units)}`}
              onClick={() => shell.selectRoad(r.id)}
            >
              <span className="badge" style={{ background: scoreColor(s), color: scoreInk(s) }}>{s}</span>
              <b>{r.name}</b>
              <span className="pill-fine">{says}</span>
            </button>
          );
        }
        const sp = it.spot;
        return (
          <button
            key={sp.id}
            type="button"
            className="road-card"
            aria-label={`${sp.name}. ${spotLabel(sp)}${sp.group_name ? `, ${sp.group_name}` : ""}, ${milesText(it.distance)} from ${shell.originName}`}
            onClick={() => shell.focusSpot(sp.id)}
          >
            <SpotMark spot={sp} scoreKey={scoreKey} />
            <b>{sp.name}</b>
            <span className="pill-fine">{spotLabel(sp)}</span>
          </button>
        );
      })}
      {/* Easter egg 2 (plan 28): swipe to the end of a full row of roads. Not with only a couple. */}
      {items.filter((it) => it.kind === "road").length >= END_SIGN_MIN && (
        <div className="road-end" aria-hidden="true">
          <span className="road-end-sign"><span>ROAD<br />ENDS</span></span>
          The fun doesn&apos;t.
        </div>
      )}
    </div>
    </>
  );
}
