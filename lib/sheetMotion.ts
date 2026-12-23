/**
 * Moving the phone sheet smoothly (13.2). Changing a panel's height makes the
 * phone lay out and repaint everything in it on every frame, which stutters
 * over the map. Sliding it (a transform) only moves a finished picture, which
 * the phone's graphics chip does on its own. So the sheet is sized once, then
 * slid, and given its real height again when it stops.
 */

import type { SheetState } from "./mapShell";

const MS = 240;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/** The sheet's slide, for the map to move in step with it (plan 42). */
export const SHEET_MS = MS;

/** EASE as a function of 0..1, for things animated in JS (the map's camera). */
export function sheetEase(t: number): number {
  const [x1, y1, x2, y2] = [0.2, 0.8, 0.2, 1];
  const bez = (u: number, a: number, b: number) => 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
  // Find the curve's u for this time (x), then read its progress (y).
  let lo = 0, hi = 1, u = t;
  for (let i = 0; i < 20; i++) {
    u = (lo + hi) / 2;
    if (bez(u, x1, x2) < t) lo = u;
    else hi = u;
  }
  return bez(u, y1, y2);
}

/** How far a transform slides the element down, in px. */
function shift(el: HTMLElement): number {
  const t = getComputedStyle(el).transform;
  return !t || t === "none" ? 0 : new DOMMatrixReadOnly(t).m42;
}

/** How much of the sheet shows above the bottom of the screen, even mid-slide. */
export function shownHeight(el: HTMLElement): number {
  return Math.max(0, el.offsetHeight - shift(el));
}

/** Stop any slide and drop the sizes set here, so the stylesheet's height applies. */
export function release(el: HTMLElement): void {
  for (const a of el.getAnimations()) a.cancel();
  el.style.height = "";
  el.style.transform = "";
  el.style.paddingTop = "";
}

/**
 * Room for the clock and camera above what's in the sheet, with the sheet's top
 * edge `top` px down the screen (plan 85). It opens a little at a time as the
 * sheet nears the top; it used to appear all at once, and everything jumped.
 */
export function leadAt(top: number, safe: number): number {
  return Math.min(safe, Math.max(0, safe - top / 3));
}

/** The status bar's height where the app draws under it, else 0. */
export function safeTop(el: HTMLElement): number {
  return parseFloat(getComputedStyle(el).getPropertyValue("--sheet-safe")) || 0;
}

/** Hold the sheet `tall` px high, slid down so `shown` px of it show, with `lead` px clear at its top. For dragging. */
export function hold(el: HTMLElement, tall: number, shown: number, lead = 0): void {
  el.style.height = `${tall}px`;
  el.style.transform = `translateY(${tall - shown}px)`;
  const pad = lead ? `${lead}px` : "";
  if (el.style.paddingTop !== pad) el.style.paddingTop = pad;
}

export function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The stylesheet has just given the sheet a new height. Slide to it from
 * `from` px showing (null: no slide). Returns the new height.
 */
export function slideTo(el: HTMLElement, from: number | null): number {
  release(el);
  const to = el.offsetHeight;
  if (from === null || Math.abs(from - to) < 1 || reducedMotion() || !el.animate) return to;
  // Laid out once at the taller of the two, so nothing inside moves while it slides.
  const tall = Math.max(from, to);
  // Held at the start by its own style too: iPhones start a slide a little
  // late, most of all while a new page draws, and until then the sheet would
  // show at its new size (13.3).
  const safe = safeTop(el);
  const total = el.parentElement?.offsetHeight ?? tall;
  const lead = leadAt(total - from, safe);
  const leadTo = leadAt(total - to, safe);
  hold(el, tall, from, lead);
  // On its own, so the slide itself stays with the phone's graphics chip.
  const room = lead === leadTo ? null : el.animate(
    [{ paddingTop: `${lead}px` }, { paddingTop: `${leadTo}px` }],
    { duration: MS, easing: EASE, fill: "forwards" },
  );
  room?.finished.catch(() => {});
  const a = el.animate(
    [{ transform: `translateY(${tall - from}px)` }, { transform: `translateY(${tall - to}px)` }],
    { duration: MS, easing: EASE, fill: "forwards" },
  );
  a.finished.then(
    () => {
      // Together, so no frame shows the tall size without the slide.
      el.style.height = "";
      el.style.transform = "";
      el.style.paddingTop = "";
      a.cancel();
      room?.cancel();
    },
    () => {}, // cancelled: whoever cancelled it sets the size
  );
  return to;
}

/** Height of the tucked sheet (just the handle and a title). */
export const PEEK = 56;
/** "Just under half" of the screen. */
export const HALF = 0.45;
/** A finger moving faster than this (px per ms) when it lifts is a flick: go one stop that way. */
const FLICK = 0.45;


/** Where a drag that let go at `px` showing, moving at `v` px/ms (down is positive), comes to rest. */
export function restingStop(px: number, total: number, v: number, canClose: boolean): SheetState {
  const stops: [SheetState, number][] = [
    [canClose ? "closed" : "peek", canClose ? 0 : PEEK],
    ["half", total * HALF],
    ["full", total],
  ];
  if (v < -FLICK) return (stops.find(([, h]) => h > px + 8) ?? stops[stops.length - 1])[0];
  if (v > FLICK) return ([...stops].reverse().find(([, h]) => h < px - 8) ?? stops[0])[0];
  return stops.reduce((a, b) => (Math.abs(b[1] - px) < Math.abs(a[1] - px) ? b : a))[0];
}
