import { useEffect, useRef } from "react";

/**
 * Drag a row of a list by its handle to a new place (plan 108). The rows move
 * directly while the finger is down, and the new order is saved once, on
 * letting go. Near the top or bottom of the scrolling panel it scrolls.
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
      const last = box[box.length - 1];
      const at = Math.min(Math.max(box[from].top + dy, box[0].top), last.top + last.h - box[from].h);
      const middle = at + box[from].h / 2;
      to = from;
      while (to < box.length - 1 && middle > box[to + 1].top + box[to + 1].h / 2) to++;
      while (to > 0 && middle < box[to - 1].top + box[to - 1].h / 2) to--;
      row.style.transform = `translateY(${at - box[from].top}px)`;
      rows.forEach((r, i) => {
        if (i === from) return;
        const by = i > from && i <= to ? -box[from].h : i < from && i >= to ? box[from].h : 0;
        r.style.transform = by ? `translateY(${by}px)` : "";
      });
    };
    const tick = () => {
      if (scroller) {
        const r = scroller.getBoundingClientRect();
        const by = y < r.top + 48 ? -7 : y > Math.min(r.bottom, window.innerHeight) - 48 ? 7 : 0;
        const was = scroller.scrollTop;
        if (by) scroller.scrollTop += by;
        if (scroller.scrollTop !== was) place();
      }
      frame = requestAnimationFrame(tick);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      y = ev.clientY;
      place();
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      stop.current?.();
      if (ev.type === "pointerup" && to !== from) onMove(from, to);
    };
    stop.current = () => {
      cancelAnimationFrame(frame);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      ol.classList.remove("sorting");
      row.classList.remove("held");
      rows.forEach((r) => { r.style.transform = ""; });
      stop.current = null;
    };
    handle.setPointerCapture(id);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    ol.classList.add("sorting");
    row.classList.add("held");
    frame = requestAnimationFrame(tick);
  };
}
