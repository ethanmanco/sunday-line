"use client";

import { useRef } from "react";
import type { SheetState } from "@/lib/mapShell";
import { hold, shownHeight } from "@/lib/sheetMotion";

/**
 * The handle on the phone sheet. Drag it up or down and it snaps to tucked
 * away (just the handle, so the map shows), a bit under half, or full screen.
 * A tap steps between them.
 *
 * Dragging moves the sheet directly, once a frame, without redrawing the page
 * (13.2); where it lands is handed over when the finger lifts.
 */
export default function SheetGrip({ state, title, canClose, panel, onSnap }: {
  state: SheetState;
  title: string | null;
  /** Home's list can close completely; pages tuck down to the handle. */
  canClose: boolean;
  panel: React.RefObject<HTMLElement | null>;
  /** Where to rest. After a drag, `fromPx` is how much of the sheet showed when the finger lifted. */
  onSnap: (s: SheetState, fromPx?: number) => void;
}) {
  const start = useRef<{ y: number; h: number; total: number; px: number; moved: boolean; frame: number } | null>(null);

  function snapFor(px: number, total: number): SheetState {
    const stops: [SheetState, number][] = [
      [canClose ? "closed" : "peek", canClose ? 0 : PEEK],
      ["half", total * HALF],
      ["full", total],
    ];
    return stops.reduce((a, b) => (Math.abs(b[1] - px) < Math.abs(a[1] - px) ? b : a))[0];
  }

  return (
    <div
      className="sheet-grip"
      role="button"
      tabIndex={0}
      aria-label={state === "full" ? "Shrink the page to see the map" : "Show more of the page"}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSnap(state === "full" ? "half" : "full");
        } else if (e.key === "ArrowDown") onSnap(state === "full" ? "half" : canClose ? "closed" : "peek");
        else if (e.key === "ArrowUp") onSnap(state === "half" ? "full" : "half");
      }}
      onPointerDown={(e) => {
        const el = panel.current;
        if (!el) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        // Measured once here, never while moving (each read can make the phone lay the page out again).
        const h = shownHeight(el);
        start.current = { y: e.clientY, h, total: el.parentElement?.offsetHeight ?? window.innerHeight, px: h, moved: false, frame: 0 };
      }}
      onPointerMove={(e) => {
        const s = start.current;
        const el = panel.current;
        if (!s || !el) return;
        const dy = e.clientY - s.y;
        s.px = Math.max(0, Math.min(s.total, s.h - dy));
        if (!s.moved) {
          if (Math.abs(dy) <= 6) return;
          s.moved = true;
          for (const a of el.getAnimations()) a.cancel();
          hold(el, s.total, s.px); // full height once, then only slid
          return;
        }
        if (!s.frame) {
          s.frame = requestAnimationFrame(() => {
            s.frame = 0;
            hold(el, s.total, s.px);
          });
        }
      }}
      onPointerUp={(e) => {
        const s = start.current;
        start.current = null;
        if (!s) return;
        cancelAnimationFrame(s.frame);
        swallowNextClick();
        if (!s.moved) {
          // A tap: tucked or half opens up a step; full drops back to half.
          onSnap(state === "half" ? "full" : "half");
          return;
        }
        const px = Math.max(0, Math.min(s.total, s.h - (e.clientY - s.y)));
        onSnap(snapFor(px, s.total), px);
      }}
      onPointerCancel={() => {
        const s = start.current;
        start.current = null;
        if (!s?.moved) return;
        cancelAnimationFrame(s.frame);
        onSnap(state, s.px); // back to where it was
      }}
    >
      <span className="grip-bar" aria-hidden="true" />
      {state === "peek" && title && <span className="grip-title">{title}</span>}
    </div>
  );
}

/**
 * After a tap or drag on the handle, the phone still sends a click. iPhones aim
 * it at the nearest button and the sheet has already moved, so it could land on
 * the banner or avatar under the handle and open the photo (11.97). Drop it.
 */
function swallowNextClick() {
  const stop = (e: Event) => {
    // Browsers that send it to the handle itself are fine; keep waiting for a stray one.
    if ((e.target as Element | null)?.closest?.(".sheet-grip")) return;
    e.preventDefault();
    e.stopPropagation();
    window.removeEventListener("click", stop, true);
  };
  window.addEventListener("click", stop, true);
  setTimeout(() => window.removeEventListener("click", stop, true), 400);
}

/** Height of the tucked sheet (just the handle and a title). */
export const PEEK = 56;
/** "Just under half" of the screen. */
export const HALF = 0.45;
