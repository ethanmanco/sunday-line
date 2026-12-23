import { useEffect, useRef } from "react";

/** How near the panel's edge the finger has to be before it scrolls, in pixels. */
const EDGE = 48;

/**
 * Drag a row of a list by its handle to a new place (plan 108). The rows move
 * directly while the finger is down, and the new order is saved once, on
 * letting go. The panel scrolls only to reach rows of the list that are out of sight.
 */
export function useDragOrder(list: React.RefObject<HTMLElement | null>, onMove: (from: number, to: number) => void) {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  return function start(e: React.PointerEvent<HTMLElement>, from: number) {
    const ol = list.current;
    if (!ol || e.button !== 0 || !e.isPrimary || stop.current) return;
    const rows = [...ol.children] as HTMLElement[];
    const row = rows[from];
    if (!row || rows.length < 2) return;
    const handle = e.currentTarget;
    const id = e.pointerId;
    const box = rows.map((r) => ({ top: r.offsetTop, h: r.offsetHeight }));
    const scroller = ol.closest<HTMLElement>(".shell-scroll");
    const top0 = ol.getBoundingClientRect().top;
    const y0 = e.clientY;
    let y = y0;
    let to = from;
    let frame = 0;

    const place = () => {
      // How far the row went, counting any scrolling since the start.
      const dy = y - y0 + top0 - ol.getBoundingClientRect().top;
      const end = box[box.length - 1];
      const at = Math.min(Math.max(box[from].top + dy, box[0].top), end.top + end.h - box[from].h);
      // A row steps aside once the held one's edge is past its middle. The edge, not
      // the held row's own middle: that can't reach the first and last rows' middles.
      const middle = (i: number) => box[i].top + box[i].h / 2;
      to = from;
      while (to < box.length - 1 && at + box[from].h > middle(to + 1)) to++;
      if (to === from) while (to > 0 && at < middle(to - 1)) to--;
      row.style.transform = `translateY(${at - box[from].top}px)`;
      rows.forEach((r, i) => {
        if (i === from) return;
        const by = i > from && i <= to ? -box[from].h : i < from && i >= to ? box[from].h : 0;
        r.style.transform = by ? `translateY(${by}px)` : "";
      });
    };
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(now - last, 50);
      last = now;
      if (scroller && Math.abs(y - y0) > 8) {
        const r = scroller.getBoundingClientRect();
        const l = ol.getBoundingClientRect();
        const bottom = Math.min(r.bottom, window.innerHeight);
        // Only the way the finger went, and only while more of the list is hidden there.
        const up = y < y0 ? Math.min(r.top + EDGE - y, r.top - l.top) : 0;
        const down = y > y0 ? Math.min(y - bottom + EDGE, l.bottom - bottom) : 0;
        const by = up > 0 ? -up : Math.max(down, 0);
        if (by) {
          const was = scroller.scrollTop;
          scroller.scrollTop += Math.sign(by) * Math.min(Math.abs(by), Math.max(1, (Math.min(Math.abs(by), EDGE) / EDGE) * 0.5 * dt));
          if (scroller.scrollTop !== was) place();
        }
      }
      frame = requestAnimationFrame(tick);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      y = ev.clientY;
      place();
    };
    // iPhones: nothing else may scroll with this finger.
    const still = (ev: TouchEvent) => ev.preventDefault();
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      stop.current?.();
      if (ev.type === "pointerup" && to !== from) onMove(from, to);
    };
    stop.current = () => {
      cancelAnimationFrame(frame);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("touchmove", still);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      ol.classList.remove("sorting");
      row.classList.remove("held");
      rows.forEach((r) => { r.style.transform = ""; });
      stop.current = null;
    };
    handle.setPointerCapture(id);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("touchmove", still, { passive: false });
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    ol.classList.add("sorting");
    row.classList.add("held");
    frame = requestAnimationFrame(tick);
  };
}
