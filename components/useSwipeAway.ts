import { useRef, type PointerEvent, type RefObject } from "react";

/** This far sideways, or this fast (pixels a millisecond), and it goes. */
const AWAY_PX = 80;
const FLICK = 0.5;
const OUT_MS = 180;

/**
 * A card on the map that a finger can swipe left or right to close (plan 138).
 * Give the card `touch-action: pan-y`. `glass`: the part to fade, when the glass
 * is inside the card. Fading what's around glass turns its blur off (plan 144).
 */
export function useSwipeAway(card: RefObject<HTMLElement | null>, onClose: () => void, glass: RefObject<HTMLElement | null> = card) {
  const from = useRef<{ x: number; y: number; t: number; going: boolean } | null>(null);
  const set = (x: number, moving: boolean) => {
    const el = card.current;
    const fade = glass.current;
    if (!el || !fade) return;
    for (const x of [el, fade]) x.style.transition = moving ? "none" : `transform ${OUT_MS}ms ease-out, opacity ${OUT_MS}ms ease-out`;
    el.style.transform = x ? `translateX(${x}px)` : "";
    fade.style.opacity = x ? String(Math.max(0, 1 - Math.abs(x) / (el.offsetWidth * 0.9))) : "";
  };
  return {
    onPointerDown(e: PointerEvent) {
      if (e.pointerType === "mouse" || !e.isPrimary) return;
      from.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, going: false };
    },
    onPointerMove(e: PointerEvent) {
      const s = from.current;
      if (!s || !e.isPrimary) return;
      const dx = e.clientX - s.x;
      if (!s.going) {
        if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - s.y)) return;
        s.going = true;
        // Its buttons don't get this one as a tap.
        card.current?.setPointerCapture(e.pointerId);
      }
      set(dx, true);
    },
    onPointerUp(e: PointerEvent) {
      const s = from.current;
      from.current = null;
      if (!s?.going) return;
      const dx = e.clientX - s.x;
      if (Math.abs(dx) < AWAY_PX && Math.abs(dx) / Math.max(1, e.timeStamp - s.t) < FLICK) return set(0, false);
      set(Math.sign(dx) * ((card.current?.offsetWidth ?? 300) + 40), false);
      setTimeout(onClose, OUT_MS);
    },
    onPointerCancel() {
      if (from.current?.going) set(0, false);
      from.current = null;
    },
  };
}
