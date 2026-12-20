"use client";

import type { SheetState } from "@/lib/mapShell";
import type { SheetDrag } from "./shell/useSheetDrag";

/**
 * The handle on the phone sheet. Drag it up or down and it snaps to tucked
 * away (just the handle, so the map shows), a bit under half, or full screen;
 * a flick goes a stop further (plan 27). A tap steps between them. The sheet's
 * contents and the road pills drag it too (useSheetDrag).
 */
export default function SheetGrip({ state, title, canClose, drag, onSnap }: {
  state: SheetState;
  title: string | null;
  /** Home's list can close completely; pages tuck down to the handle. */
  canClose: boolean;
  drag: SheetDrag;
  /** Where to rest, for taps and keys. */
  onSnap: (s: SheetState) => void;
}) {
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
        drag.begin(e.clientY);
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          // A pointer the browser has already let go of; the drag still works while it's over the handle.
        }
      }}
      onPointerMove={(e) => drag.move(e.clientY)}
      onPointerUp={(e) => {
        swallowNextClick();
        // A tap: tucked or half opens up a step; full drops back to half.
        if (!drag.end(e.clientY)) onSnap(state === "half" ? "full" : "half");
      }}
      onPointerCancel={() => drag.cancel()}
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

