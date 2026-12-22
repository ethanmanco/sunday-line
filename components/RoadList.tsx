"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { isShort, lengthText, milesText, pavementText, scoreColor, scoreInk, speedShort, STATUS_LABEL, type View } from "@/lib/roads";
import { useMapHover, useMapShell, type ListItem } from "@/lib/mapShell";
import { spotColors, spotColorsCss, spotLabel, type Spot } from "@/lib/spots";
import { spotStretch } from "@/lib/stretch";
import { bountyPoints } from "@/lib/bounties";
import type { LoadedRoad } from "@/lib/types";

interface Props {
  items: ListItem[];
  view: View;
  scoreKey: "overall" | "scenic" | "twisty";
  units: "imperial" | "metric";
  origin: [number, number];
  originName: string;
  onSelect: (id: string) => void;
  onSpot: (id: string) => void;
  onHover: (id: string | null) => void;
  /** Short roads come last in this order, so say where they start (plan 76). */
  shortLast: boolean;
  /** "Show more" starts over when this changes (the filters), not when the map moves (11.82). */
  resetKey: string;
}

const PAGE = 60;

function warning(r: LoadedRoad, view: View): string | null {
  if (r.category === "gravel" && view !== "gravel") return "Gravel or dirt";
  if (r.category === "unsure") {
    const what = `Needs a check: ${(r.excluded[0] ?? "surface unclear").replace(/ \(needs a check\)$/, "")}`;
    return view === "bounties" ? `Bounty +${bountyPoints(r)} rep. ${what}` : what;
  }
  if (r.category === "other" && view === "all") return `Left out: ${r.excluded[0] ?? ""}`;
  return null;
}

/**
 * Plan 65: the road under the mouse on the map lights its row too. Only a row
 * already in view shows it: the list never scrolls to it. Its own component, and
 * a class set on the row, so hovering doesn't re-render the whole list.
 */
function MapHoverRow({ list }: { list: React.RefObject<HTMLOListElement | null> }) {
  const hoverId = useMapHover();
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    el.querySelector(".road.lit")?.classList.remove("lit");
    if (hoverId) el.querySelector(`.road[data-road="${CSS.escape(hoverId)}"]`)?.classList.add("lit");
  }, [hoverId, list]);
  return null;
}

/** Roads and spots in one list, in the order the filters chose. */
export default function RoadList({ items, view, scoreKey, units, originName, onSelect, onSpot, onHover, shortLast, resetKey }: Props) {
  const [shown, setShown] = useState(PAGE);
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => setShown(PAGE), [resetKey]);
  const roads = items;

  if (!roads.length) {
    return (
      <p className="empty">
        Nothing matches. Zoom or pan the map out, or turn off &quot;Only what&apos;s in the map view&quot;.
      </p>
    );
  }
  const firstShort = shortLast ? items.findIndex((it) => it.kind === "road" && isShort(it.road)) : -1;
  const label = scoreKey === "overall" ? "Overall" : scoreKey === "scenic" ? "Scenic" : "Twisty";
  return (
    <>
      <MapHoverRow list={listRef} />
      <ol className="roads" ref={listRef}>
        {items.slice(0, shown).map((it, i) => {
          if (it.kind === "spot") {
            const sp = it.spot;
            return (
              <li key={sp.id}>
                <button type="button" className="road" onClick={() => onSpot(sp.id)}>
                  <SpotMark spot={sp} scoreKey={scoreKey} />
                  <span className="road-main">
                    <span className="road-name"><span className="rank">{i + 1}.</span> {sp.name}</span>
                    <span className="road-meta">{spotLabel(sp)}{sp.group_name ? ` · ${sp.group_name}` : ""}</span>
                    <span className="road-meta">{milesText(it.distance)} from {originName}</span>
                  </span>
                  <span className="status">Spot</span>
                </button>
              </li>
            );
          }
          const r = it.road;
          const s = r.scores[scoreKey];
          const warn = warning(r, view);
          return (
            <Fragment key={r.id}>
            {i === firstShort && <li className="list-head"><h2>Shorter roads</h2><span>under {units === "metric" ? "3 km" : "1.9 miles"}</span></li>}
            <li>
              <button
                type="button"
                className="road"
                data-road={r.id}
                onClick={() => onSelect(r.id)}
                onMouseEnter={() => onHover(r.id)}
                onMouseLeave={() => onHover(null)}
                onFocus={() => onHover(r.id)}
                onBlur={() => onHover(null)}
              >
                <span className="badge" style={{ background: scoreColor(s), color: scoreInk(s) }} aria-label={`${label} ${s}`}>
                  {s}
                </span>
                <span className="road-main">
                  <span className="road-name">
                    <span className="rank">{i + 1}.</span> {r.name}
                  </span>
                  <span className="road-meta">
                    Twisty {r.scores.twisty} · Speed {r.scores.speed} · Pavement {pavementText(r.scores)}
                  </span>
                  <span className="road-meta">
                    {lengthText(r, units)} · {speedShort(r)} · {milesText(it.distance)} from {originName}
                  </span>
                  {warn && <span className="road-warn">{warn}</span>}
                </span>
                <span className="status">{STATUS_LABEL[r.status]}</span>
              </button>
            </li>
            </Fragment>
          );
        })}
      </ol>
      {shown < roads.length && (
        <button type="button" className="more" onClick={() => setShown(shown + PAGE)}>
          Show more ({roads.length - shown} left)
        </button>
      )}
    </>
  );
}

/** A spot's marker in lists: the score of the road it sits on, or a colored dot. */
export function SpotMark({ spot, scoreKey }: { spot: Spot; scoreKey: Exclude<keyof LoadedRoad["scores"], "pavement_known"> }) {
  const shell = useMapShell();
  const road = shell?.spotRoad(spot.id);
  // Whose it is, as a ring around the score (like the outline on the map, 11.48).
  const colors = spotColors(spot);
  const ring = { boxShadow: colors.map((c, i) => `0 0 0 ${2 + i * 2}px ${c}`).join(", ") };
  if (road) {
    // A stretch of the road gets its own score.
    const part = spotStretch(spot, road, shell?.stretchModel);
    const s = (part?.scores ?? road.scores)[scoreKey];
    return <span className="badge" style={{ background: scoreColor(s), color: scoreInk(s), ...ring }} title={`${road.name}: ${s}`}>{s}</span>;
  }
  const own = shell?.roadScore(spot.id);
  if (own?.status === "done" && own.scores) {
    const s = own.scores[scoreKey] ?? own.scores.overall;
    return <span className="badge" style={{ background: scoreColor(s), color: scoreInk(s), ...ring }} title={`Scored on request: ${s}`}>{s}</span>;
  }
  return <span className={`spot-dot${spot.kind === "road" ? " is-road" : ""}`} style={{ background: spotColorsCss(colors) }} aria-hidden="true" />;
}
