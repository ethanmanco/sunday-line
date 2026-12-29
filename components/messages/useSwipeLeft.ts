import { useRef } from "react";

/**
 * Drag a message left with a finger to uncover what's behind it (plan 105).
 * Moves the line directly while the finger is down (globals.css .msg-line
 * reads --x), then lets the stylesheet finish the slide. A drag that's more up
 * and down than sideways is left alone, so the chat still scrolls. With a
 * mouse, dragging selects text as usual; the button beside the message opens it.
 */
export function useSwipeLeft(line: React.RefObject<HTMLElement | null>, open: boolean, onOpen: (open: boolean) => void, enabled: boolean) {
  const d = useRef<{ id: number; x: number; y: number; w: number; at: number; on: boolean; last: number; v: number; t: number } | null>(null);
  // The tap that some phones send after a drag shouldn't count as one.
  const dragged = useRef(false);
  if (!enabled) return {};

  const done = (e: React.PointerEvent, cancelled: boolean) => {
    const s = d.current;
    if (!s || s.id !== e.pointerId) return;
    d.current = null;
    const el = line.current;
    if (!s.on || !el) return;
    el.classList.remove("dragging");
    el.style.removeProperty("--x");
    // A quick flick decides by its direction, a slow drag by where it ended.
    const flick = !cancelled && Math.abs(s.v) > 0.3;
    onOpen(cancelled ? open : flick ? s.v < 0 : s.at < -s.w / 2);
  };

  return {
    onPointerDown(e: React.PointerEvent) {
      dragged.current = false;
      const w = line.current?.querySelector<HTMLElement>(".msg-acts")?.offsetWidth ?? 0;
      if (e.pointerType === "mouse" || !e.isPrimary || !w || (e.target as Element).closest(".msg-acts")) return;
      d.current = { id: e.pointerId, x: e.clientX, y: e.clientY, w, at: 0, on: false, last: e.clientX, v: 0, t: e.timeStamp };
    },
    onPointerMove(e: React.PointerEvent) {
      const s = d.current;
      const el = line.current;
      if (!s || !el || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      if (!s.on) {
        if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
        if (Math.abs(dx) <= Math.abs(dy)) {
          d.current = null;
          return;
        }
        s.on = true;
        s.x = e.clientX; // start from here, so it doesn't jump by the distance it took to tell
        dragged.current = true;
        el.setPointerCapture(e.pointerId);
        el.classList.add("dragging");
      }
      const to = Math.min(0, (open ? -s.w : 0) + e.clientX - s.x);
      // Past the buttons it gets heavier.
      s.at = to < -s.w ? -s.w + (to + s.w) * 0.25 : to;
      const dt = e.timeStamp - s.t;
      if (dt > 0) s.v = 0.6 * ((e.clientX - s.last) / dt) + 0.4 * s.v;
      s.last = e.clientX;
      s.t = e.timeStamp;
      el.style.setProperty("--x", `${s.at}px`);
    },
    onPointerUp: (e: React.PointerEvent) => done(e, false),
    onPointerCancel: (e: React.PointerEvent) => done(e, true),
    onClickCapture(e: React.MouseEvent) {
      if (!dragged.current) return;
      dragged.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
    onKeyDown(e: React.KeyboardEvent) {
      if (e.key === "Escape" && open) onOpen(false);
    },
  };
}
