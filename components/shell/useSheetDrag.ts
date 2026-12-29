"use client";

import { useEffect, useMemo, useRef } from "react";
import type { SheetState } from "@/lib/mapShell";
import { hold, leadAt, restingStop, safeTop, shownHeight } from "@/lib/sheetMotion";

type Opts = {
  state: SheetState;
  /** Home's list can close completely; pages tuck down to the handle. */
  canClose: boolean;
  panel: React.RefObject<HTMLElement | null>;
  /** Where to rest. After a drag, `fromPx` is how much of the sheet showed when the finger lifted. */
  onSnap: (s: SheetState, fromPx?: number) => void;
};

type Drag = { y: number; h: number; total: number; safe: number; px: number; moved: boolean; frame: number; trail: { y: number; t: number }[] };

/**
 * Dragging the phone sheet (plan 27), shared by its handle, its contents and
 * the road pills. Moves the sheet directly, once a frame, without redrawing
 * the page (13.2); where it lands, and how fast the finger was going, is
 * handed over when the finger lifts, so a quick flick goes a stop further.
 */
export function useSheetDrag(opts: Opts) {
  const o = useRef(opts);
  useEffect(() => {
    o.current = opts;
  });
  const d = useRef<Drag | null>(null);

  return useMemo(() => ({
    state: () => o.current.state,
    /** A finger is down at `y`. Measured once here, never while moving. */
    begin(y: number) {
      const el = o.current.panel.current;
      if (!el) return;
      const h = shownHeight(el);
      d.current = { y, h, total: el.parentElement?.offsetHeight ?? window.innerHeight, safe: safeTop(el), px: h, moved: false, frame: 0, trail: [] };
    },
    move(y: number) {
      const s = d.current;
      const el = o.current.panel.current;
      if (!s || !el) return;
      const dy = y - s.y;
      s.px = Math.max(0, Math.min(s.total, s.h - dy));
      const t = performance.now();
      s.trail.push({ y, t });
      while (s.trail.length > 2 && t - s.trail[0].t > 100) s.trail.shift();
      if (!s.moved) {
        if (Math.abs(dy) <= 6) return;
        s.moved = true;
        for (const a of el.getAnimations()) a.cancel();
        hold(el, s.total, s.px, leadAt(s.total - s.px, s.safe)); // full height once, then only slid
        return;
      }
      if (!s.frame) {
        s.frame = requestAnimationFrame(() => {
          s.frame = 0;
          hold(el, s.total, s.px, leadAt(s.total - s.px, s.safe));
        });
      }
    },
    /** The finger lifted at `y`. False if it never really moved (a tap). */
    end(y: number): boolean {
      const s = d.current;
      d.current = null;
      if (!s) return false;
      cancelAnimationFrame(s.frame);
      if (!s.moved) return false;
      const px = Math.max(0, Math.min(s.total, s.h - (y - s.y)));
      const first = s.trail[0];
      const dt = first ? performance.now() - first.t : 0;
      const v = first && dt > 0 && dt < 160 ? (y - first.y) / dt : 0;
      o.current.onSnap(restingStop(px, s.total, v, o.current.canClose), px);
      return true;
    },
    /** The phone took the touch away: back to where it was. */
    cancel() {
      const s = d.current;
      d.current = null;
      if (!s?.moved) return;
      cancelAnimationFrame(s.frame);
      o.current.onSnap(o.current.state, s.px);
    },
  }), []);
}

export type SheetDrag = ReturnType<typeof useSheetDrag>;

/** The nearest element between `from` and `stop` that scrolls up and down. */
export function scrollerOf(from: Element, stop: Element): HTMLElement | null {
  for (let n: Element | null = from; n && n !== stop.parentElement; n = n.parentElement) {
    if (!(n instanceof HTMLElement) || n.scrollHeight <= n.clientHeight + 1) continue;
    const oy = getComputedStyle(n).overflowY;
    if (oy === "auto" || oy === "scroll") return n;
  }
  return null;
}

const NOT_HERE = ".sheet-grip, input, textarea, select, [contenteditable], [data-no-sheet-drag]";

/**
 * Touches on `area` that should move the sheet instead of scrolling (plan 27):
 * pulling down when what's under the finger is scrolled to the top, and
 * pushing up while the sheet isn't full yet (`up` says when). Decided on the
 * first real move, before the phone starts scrolling; sideways swipes are left alone.
 */
export function useTouchSheetDrag(
  area: React.RefObject<HTMLElement | null>,
  drag: SheetDrag,
  enabled: boolean,
  opts: { down: boolean; up: () => boolean },
) {
  const down = opts.down;
  const up = useRef(opts.up);
  useEffect(() => {
    up.current = opts.up;
  });
  useEffect(() => {
    const el = area.current;
    if (!el || !enabled) return;
    let t: { x: number; y: number; scroller: HTMLElement | null; decided: boolean; drag: boolean } | null = null;
    const onStart = (e: TouchEvent) => {
      const target = e.target as Element | null;
      if (e.touches.length !== 1 || !target || target.closest(NOT_HERE)) {
        t = null;
        return;
      }
      const p = e.touches[0];
      t = { x: p.clientX, y: p.clientY, scroller: scrollerOf(target, el), decided: false, drag: false };
    };
    const onMove = (e: TouchEvent) => {
      if (!t) return;
      const p = e.touches[0];
      if (!t.decided) {
        const dx = p.clientX - t.x;
        const dy = p.clientY - t.y;
        if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
        t.decided = true;
        const atTop = !t.scroller || t.scroller.scrollTop <= 0;
        t.drag = Math.abs(dy) > Math.abs(dx) && ((dy > 0 && down && atTop) || (dy < 0 && up.current()));
        if (!t.drag) {
          t = null;
          return;
        }
        drag.begin(t.y);
      }
      e.preventDefault();
      drag.move(p.clientY);
    };
    const onEnd = (e: TouchEvent) => {
      if (t?.drag) drag.end(e.changedTouches[0]?.clientY ?? t.y);
      t = null;
    };
    const onCancel = () => {
      if (t?.drag) drag.cancel();
      t = null;
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onCancel);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onCancel);
    };
  }, [area, drag, enabled, down]);
}
