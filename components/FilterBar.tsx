"use client";

import { useEffect, useRef, useState } from "react";
import { useMapShell, type MapShell as Shell } from "@/lib/mapShell";
import { levelFor } from "@/lib/roadData";
import { defaultSort, SORTS, VIEWS, type SortKey, type View } from "@/lib/roads";
import { FilterIcon, SortIcon } from "./ActionIcons";
import ViewSeg from "./ViewSeg";

const DISTANCES = [null, 10, 25, 50, 100, 200];
const LENGTHS = [0, 3, 5, 10];

/** The list's title in the installed app (plan 31): the road type the top switch picked. */
const TITLES: Record<View, string> = {
  drivers: "Driver's roads", scenic: "Scenic roads", gravel: "Gravel roads", bounties: "Bounties", all: "All roads",
};
/** How the list is ordered, in words. */
const ORDER: Record<SortKey, string> = {
  overall: "best overall first", twisty: "twistiest first", sweepers: "best sweepers first", speed: "best speed first", pavement: "best pavement first",
  scenic: "most scenic first", elevation: "most climb first", traffic: "low traffic first", length: "longest first", distance: "closest first",
};

/**
 * What shows in the list, the cards, and on the map: the road view, then sort.
 * Distance, length, and where distances run from tuck under "Filters". How the
 * map looks (style, satellite, which spots) is the Map look sheet (plan 23).
 *
 * In the installed app the top switch already picks the road type, so there
 * the list gets a title with round Sort and Filter buttons instead (plan 31;
 * CSS picks which shows, the same rule that shows the switch). All and Off
 * move into Filters there.
 *
 * A computer has that title row too, under its own switch for the road types,
 * and Hide roads in Filters (plan 145). Phone browsers keep the chips.
 */
/** Zoomed out, the list holds the best few roads per square while the map draws them all (plan 86). */
function roadWord(shell: Shell): string {
  const top = shell.bounds && levelFor(shell.bounds) !== "cells" ? "top " : "";
  return `${top}${shell.roadCount === 1 ? "road" : "roads"}`;
}

export default function FilterBar() {
  const shell = useMapShell();
  const [more, setMore] = useState(false);
  // The type you had before Every road type, so tapping it again goes back (plan 51).
  const lastType = useRef<View>("drivers");
  const view = shell?.filters.view;
  useEffect(() => {
    if (view && view !== "all") lastType.current = view;
  }, [view]);
  if (!shell) return null;
  const f = shell.filters;
    const setView = (view: View) => {
    shell.setShowRoads(true);
    shell.setFilters({ ...f, view, sort: f.sort === "distance" ? "distance" : defaultSort(view) });
  };
  // What's been changed from how it starts. Your location being on isn't a filter (plan 143).
  const changed = [f.maxMiles !== null, f.minMiles > 0, !f.inView].filter(Boolean).length;
  const roads = `${shell.roadCount} ${roadWord(shell)}`;
  const spots = shell.spotCount ? `${shell.spotCount} ${shell.spotCount === 1 ? "spot" : "spots"}` : null;
  const counted = shell.showRoads ? [roads, spots].filter(Boolean).join(" and ") : spots ?? "No spots";
  // A count of only the ones that came would be wrong (plan 182).
  const out = shell.showRoads && shell.roadsMissing;
  const sortSelect = (label?: string) => (
    <select aria-label={label} value={f.sort} onChange={(e) => shell.setFilters({ ...f, sort: e.target.value as SortKey })}>
      {SORTS.filter((s) => shell.showRoads || s.key === "distance").map((s) => (
        <option key={s.key} value={s.key}>{s.key === "distance" ? "Closest first" : s.label}</option>
      ))}
    </select>
  );

  const filterButton = (
    <button type="button" className="round-act" aria-expanded={more} aria-controls="more-options" title="Filters"
      aria-label={changed ? `Filters, ${changed} on` : "Filters"} onClick={() => setMore(!more)}>
      <FilterIcon />
      {changed > 0 && <span className="act-dot" aria-hidden="true" />}
    </button>
  );

  return (
    <div className="filters">
      <div className="desk-only"><ViewSeg views={VIEWS} current={shell.showRoads ? f.view : null} onPick={setView} /></div>
      <div className="roads-head">
        <div className="roads-head-text">
          <h2>{shell.showRoads ? TITLES[f.view] : "Roads hidden"}</h2>
          <p>{out ? "Some roads didn't load" : <>{counted}{f.inView ? " in view" : ""}</>}{shell.showRoads ? ` · ${ORDER[f.sort]}` : ""}</p>
        </div>
        <label className="round-act" title="Sort">
          <SortIcon />
          {sortSelect("Sort")}
        </label>
        {filterButton}
      </div>
      <div className="show-group full-only" role="group" aria-label="Roads">
        <span className="show-label">Roads</span>
        <div className="chips">
          {VIEWS.map((v) => (
            <button key={v.key} type="button" className="chip" aria-pressed={shell.showRoads && f.view === v.key} title={v.hint} onClick={() => setView(v.key)}>
              {v.label}
            </button>
          ))}
          <button type="button" className="chip" aria-pressed={!shell.showRoads} onClick={() => shell.setShowRoads(false)}>Off</button>
        </div>
      </div>
      <div className="sort-row full-only">
        <label className="sort-select">
          <span>Sort</span>
          {sortSelect()}
        </label>
        {filterButton}
      </div>

      {more && (
        <div id="more-options" className="more-options">
          <div className="chips app-only" role="group" aria-label="Which roads">
            <button type="button" className="chip" aria-pressed={shell.showRoads && f.view === "all"} title={VIEWS.find((v) => v.key === "all")?.hint}
              onClick={() => (shell.showRoads && f.view === "all" ? setView(lastType.current) : setView("all"))}>
              Every road type
            </button>
            <button type="button" className="chip" aria-pressed={!shell.showRoads} onClick={() => shell.setShowRoads(!shell.showRoads)}>
              Hide roads
            </button>
          </div>
          <div className="option-selects">
            <label>
              <span>Distance from {shell.originName}</span>
              <select
                value={f.maxMiles ?? "any"}
                onChange={(e) => shell.setFilters({ ...f, maxMiles: e.target.value === "any" ? null : Number(e.target.value) })}
              >
                {DISTANCES.map((d) => (
                  <option key={d ?? "any"} value={d ?? "any"}>{d === null ? "Any distance" : `Within ${d} mi`}</option>
                ))}
              </select>
            </label>
            {shell.showRoads && (
              <label>
                <span>Road length</span>
                <select value={f.minMiles} onChange={(e) => shell.setFilters({ ...f, minMiles: Number(e.target.value) })}>
                  {LENGTHS.map((x) => (
                    <option key={x} value={x}>{x === 0 ? "Any length" : `${x} mi or more`}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="chips">
            <button type="button" className="chip" aria-pressed={f.inView} onClick={() => shell.setFilters({ ...f, inView: !f.inView })}>
              Only what&apos;s in the map view
            </button>
            <button type="button" className="chip desk-only" aria-pressed={!shell.showRoads} onClick={() => shell.setShowRoads(!shell.showRoads)}>
              Hide roads
            </button>
          </div>
          <div className="chips">
            <button type="button" className="chip" disabled={shell.locating} onClick={shell.locateMe}>
              {shell.locating ? "Finding you..." : "Use my location"}
            </button>
            <button type="button" className="chip" aria-pressed={shell.settingLocation} onClick={() => shell.startSettingLocation()}>
              Set a location on the map
            </button>
            {shell.usingMyLocation && (
              <button type="button" className="chip" onClick={shell.clearMyLocation}>Measure from the map center</button>
            )}
          </div>
          <p className="fine">
            Distances are measured from {shell.originName}. Your location stays on this device and is never saved.
          </p>
          {shell.locationError && <p className="hint warn">{shell.locationError}</p>}
        </div>
      )}

      <p className="count full-only" aria-live="polite">
        {out ? "Some roads didn't load" : [
          shell.showRoads ? `${shell.roadCount} ${roadWord(shell)}` : null,
          `${shell.spotCount} ${shell.spotCount === 1 ? "spot" : "spots"}`,
        ].filter(Boolean).join(" and ")}
        {f.inView && !out ? " in view" : ""}
      </p>
    </div>
  );
}
