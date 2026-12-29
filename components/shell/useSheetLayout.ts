"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { HALF, PEEK, release, shownHeight, slideTo } from "@/lib/sheetMotion";
import type { SheetState } from "@/lib/mapShell";

const SHEET_MEDIA = "(max-width: 899px) and (orientation: portrait), (max-width: 599px)";
const DESK_MEDIA = "(min-width: 900px)";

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

  // How tall the map and sheet's box really is: the installed app has no top bar
  // over it, and its height isn't the window's (plan 108).
  const [shellH, setShellH] = useState(748);
  useLayoutEffect(() => {
    const box = panel.current?.parentElement;
    if (!box) return;
    const u = () => setShellH(box.clientHeight);
    u();
    const ro = new ResizeObserver(u);
    ro.observe(box);
    return () => ro.disconnect();
  }, [panel]);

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

  // Desktop (plan 56): the list floats over the map, so the map's center moves right of it.
  const [desk, setDesk] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(DESK_MEDIA);
    const update = () => setDesk(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // A full sheet hides the map, so the map stays as it was behind it (plan 85).
  const [covered, setCovered] = useState(0);
  const open = panelOpen === "half" ? Math.round(shellH * HALF) : panelOpen === "peek" ? PEEK : 0;
  if (panelOpen !== "full" && covered !== open) setCovered(open);
  const bottomInset = !isSheet ? 0 : panelOpen === "full" ? covered : open;
  return { isSheet, mounted, bottomInset, settleFrom, desk };
}
