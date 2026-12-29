"use client";

import { useEffect, useRef } from "react";
import { useMapShell } from "./mapShell";
import type { Spot } from "./spots";
import type { LL } from "./mapShell";

/**
 * A profile, group, or event page on the shared map: its spots replace the
 * usual layers while it's open, the panel is wider on big screens, and on
 * phones it opens halfway so the map shows above it. `onTap`: what a tap on one
 * of the spots does instead of opening it (picking saved spots, plan 72). `line`:
 * the way between them, for a trip (plan 121).
 */
export function usePageOnMap(title: string | null, spots: Spot[] | null, onTap?: (id: string) => void, line?: LL[] | null) {
  const shell = useMapShell();
  const tap = useRef(onTap);
  tap.current = onTap;
  const taps = !!onTap;
  // These never change (13.23), so this runs on arrival and departure only.
  const setPanelWide = shell?.setPanelWide;
  const setSheet = shell?.setSheet;
  const setOverlay = shell?.setOverlay;
  useEffect(() => {
    if (!setPanelWide || !setSheet || !setOverlay) return;
    setPanelWide(true);
    setSheet("half");
    return () => {
      setOverlay(null);
      setPanelWide(false);
    };
  }, [setPanelWide, setSheet, setOverlay]);
  // "none" until loaded; then the IDs (an empty list is still a list).
  const key = spots ? `s:${spots.map((s) => s.id).join(",")}` : "none";
  const has = spots ? spots.length > 0 : null;
  useEffect(() => {
    if (!shell || !title || has === null) return;
    // Nothing to show on the map: give the page the whole screen. Only when that
    // changes: reordering or removing one leaves the sheet where it was put.
    shell.setSheet(has ? "half" : "full");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, has]);
  // Their colors can change alone (a spot picked for a group): the map redraws, the sheet stays.
  const look = spots ? `${key}|${spots.map((s) => s.colors?.join() ?? "").join(";")}` : "none";
  useEffect(() => {
    if (!setOverlay || !title || !spots) return;
    setOverlay({ title, spots, line, ...(taps ? { onTap: (id: string) => tap.current?.(id) } : {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, look, taps, line]);
  return shell;
}
