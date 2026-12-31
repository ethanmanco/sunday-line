"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { isShort, lengthText, milesText, pavementKnown, scoreColor, scoreInk, speedRow, STATUS_LABEL, trafficCount, trafficShort, type SortKey, type View } from "@/lib/roads";
import { useMapHover, useMapShell, type ListItem } from "@/lib/mapShell";
import { useAuth } from "@/components/AuthProvider";
import SpotIcon from "@/components/spots/SpotIcon";
import { ownerCss, spotColors, spotLabel, spotMiles, type Spot } from "@/lib/spots";
import { spotScores, spotTraffic } from "@/lib/spotOrder";
import { bountyPoints } from "@/lib/bounties";
import type { LoadedRoad, Scores } from "@/lib/types";

interface Props {
  items: ListItem[];
  view: View;
  scoreKey: "overall" | "scenic" | "twisty";
  /** Sorted by Sweepers a row shows Flow instead of Twisty, and by Low traffic the count: that is what put it there. */
  sort: SortKey;
  units: "imperial" | "metric";
  origin: [number, number];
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

/** The first number at the end of a row: Twisty, or what the chosen order goes by. */
function SortStat({ sort, scores, traffic }: { sort: SortKey; scores: Scores; traffic: number | null }) {
  if (sort === "traffic") {
    return <span aria-label={traffic === null ? "No traffic count" : undefined}>cars a day <b>{trafficShort(traffic)}</b></span>;
  }
  return sort === "sweepers" ? <span>Flow <b>{scores.flow}</b></span> : <span>Twisty <b>{scores.twisty}</b></span>;
}

/** Roads and spots in one list, in the order the filters chose. */
export default function RoadList({ items, view, scoreKey, sort, units, onSelect, onSpot, onHover, shortLast, resetKey }: Props) {
  const shell = useMapShell();
  const [shown, setShown] = useState(PAGE);
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => setShown(PAGE), [resetKey]);
  const roads = items;

  if (!roads.length && shell?.roadsMissing) {
    return (
      <div className="empty">
        <p>The roads here didn&apos;t load. Check your connection and try again.</p>
        <button type="button" className="chip" onClick={shell.retryRoads}>Try again</button>
      </div>
    );
  }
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
      <ol className="roads map-list" ref={listRef}>
        {items.slice(0, shown).map((it, i) => {
          if (it.kind === "spot") return <SpotRow key={it.spot.id} item={it} scoreKey={scoreKey} sort={sort} onSpot={onSpot} />;
          const r = it.road;
          const s = r.scores[scoreKey];
          const warn = warning(r, view);
          return (
            <Fragment key={r.id}>
            {i === firstShort && <li className="short-head"><h2>Shorter roads</h2><span>under {units === "metric" ? "3 km" : "1.9 miles"}</span></li>}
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
                  <span className="road-name">{r.name}</span>
                  <span className="road-meta">
                    {lengthText(r, units)} · {speedRow(r)} · <span className="whole">{milesText(it.distance)} away</span>
                    {pavementKnown(r.scores) && <> · <span className="whole">pavement {r.scores.pavement}</span></>}
                    {r.status !== "candidate" && !r.added && ` · ${STATUS_LABEL[r.status]}`}
                  </span>
                  {r.added?.by && <span className="road-meta">Added by {r.added.by.display_name}</span>}
                  {warn && <span className="road-warn">{warn}</span>}
                </span>
                <span className="road-stats">
                  <SortStat sort={sort} scores={r.scores} traffic={trafficCount(r)} />
                  <span>Speed <b>{r.scores.speed}</b></span>
                </span>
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

/** A spot in the list. A road someone added to the public map reads like the roads around it, and says who added it (plan 130). */
function SpotRow({ item: { spot, distance }, scoreKey, sort, onSpot }: {
  item: Extract<ListItem, { kind: "spot" }>;
  scoreKey: Props["scoreKey"];
  sort: SortKey;
  onSpot: (id: string) => void;
}) {
  const shell = useMapShell();
  const own = shell?.roadScore(spot.id);
  const scores = spotScores(spot, shell?.spotRoad(spot.id), own, shell?.stretchModel);
  const by = spot.owner && spot.public_status === "approved" ? `Added by ${spot.owner.display_name}` : null;
  return (
    <li>
      <button type="button" className="road" onClick={() => onSpot(spot.id)}>
        <SpotMark spot={spot} scoreKey={scoreKey} />
        <span className="road-main">
          <span className="road-name">{spot.name}</span>
          <span className="road-meta">
            {spot.kind === "road" && spot.line ? `${spotMiles(spot).toFixed(1)} mi` : spotLabel(spot)}
            {spot.group_name ? ` · ${spot.group_name}` : ""} · <span className="whole">{milesText(distance)} away</span>
          </span>
          {by && <span className="road-meta">{by}</span>}
        </span>
        {scores && (
          <span className="road-stats">
            <SortStat sort={sort} scores={scores} traffic={spotTraffic(shell?.spotRoad(spot.id), own)} />
            <span>Speed <b>{scores.speed}</b></span>
          </span>
        )}
      </button>
    </li>
  );
}

/** A spot's marker in lists: the score of the road it sits on, or a colored dot. */
export function SpotMark({ spot, scoreKey }: { spot: Spot; scoreKey: Exclude<keyof LoadedRoad["scores"], "pavement_known" | "surface" | "quiet"> }) {
  const shell = useMapShell();
  const road = shell?.spotRoad(spot.id);
  // Whose it is, as a ring around the score (like its line on the map, 11.48).
  const { user } = useAuth();
  const colors = spotColors(spot, user?.id ?? null);
  const ring = { boxShadow: colors.map((c, i) => `0 0 0 ${2 + i * 2}px ${ownerCss(c)}`).join(", ") };
  if (road) {
    // A stretch of the road gets its own score.
    const s = (spotScores(spot, road, null, shell?.stretchModel) ?? road.scores)[scoreKey];
    return <span className="badge" style={{ background: scoreColor(s), color: scoreInk(s), ...ring }} title={`${road.name}: ${s}`}>{s}</span>;
  }
  const own = shell?.roadScore(spot.id);
  if (own?.status === "done" && own.scores) {
    const s = own.scores[scoreKey] ?? own.scores.overall;
    return <span className="badge" style={{ background: scoreColor(s), color: scoreInk(s), ...ring }} title={`Scored on request: ${s}`}>{s}</span>;
  }
  return <SpotIcon spot={spot} colors={colors} />;
}
