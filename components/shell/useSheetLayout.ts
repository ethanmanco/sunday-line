"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { HALF, PEEK } from "../SheetGrip";
import { release, shownHeight, slideTo } from "@/lib/sheetMotion";
import type { SheetState } from "@/lib/mapShell";

const SHEET_MEDIA = "(max-width: 899px) and (orientation: portrait), (max-width: 599px)";

/**
 * The phone sheet (split from MapShell, 13.24): whether the panel is a sheet
 * at all, sliding it to its new height (13.2), and the room it takes at the
 * bottom so fitted views stay visible.
 */
export function useSheetLayout(panel: { current: HTMLElement | null }, panelOpen: SheetState) {
  const [isSheet, setIsSheet] = useState(false);
  // False until the scripts know the screen (11.67); until then CSS picks the layout.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(SHEET_MEDIA);
    const update = () => setIsSheet(mq.matches);
    update();
    setMounted(true);
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const [vh, setVh] = useState(800);
  useEffect(() => {
    const u = () => setVh(window.innerHeight);
    u();
    window.addEventListener("resize", u);
    return () => window.removeEventListener("resize", u);
  }, []);

  // The sheet's last resting height, and where a drag let go (13.2).
  const sheetH = useRef<number | null>(null);
  const dragFrom = useRef<number | null>(null);
  const [settle, setSettle] = useState(0);
  // Slide the sheet to its new height instead of growing it frame by frame.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    if (!isSheet) {
      release(el);
      sheetH.current = null;
      return;
    }
    const from = dragFrom.current ?? (el.getAnimations().length ? shownHeight(el) : sheetH.current);
    dragFrom.current = null;
    sheetH.current = slideTo(el, from);
  }, [panel, isSheet, panelOpen, settle]);
  /** After a drag: slide on from where the finger let go, even if it lands where it started. */
  const settleFrom = useCallback((px: number) => {
    dragFrom.current = px;
    setSettle((n) => n + 1);
  }, []);

  const shellH = vh - 52;
  const bottomInset = !isSheet ? 0 : panelOpen === "half" ? Math.round(shellH * HALF) : panelOpen === "peek" ? PEEK : 0;
  return { isSheet, mounted, bottomInset, settleFrom };
}
