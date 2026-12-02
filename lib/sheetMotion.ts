/**
 * Moving the phone sheet smoothly (13.2). Changing a panel's height makes the
 * phone lay out and repaint everything in it on every frame, which stutters
 * over the map. Sliding it (a transform) only moves a finished picture, which
 * the phone's graphics chip does on its own. So the sheet is sized once, then
 * slid, and given its real height again when it stops.
 */

const MS = 240;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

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
}

/** Hold the sheet `tall` px high, slid down so `shown` px of it show. For dragging. */
export function hold(el: HTMLElement, tall: number, shown: number): void {
  el.style.height = `${tall}px`;
  el.style.transform = `translateY(${tall - shown}px)`;
}

function reducedMotion(): boolean {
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
  hold(el, tall, from);
  const a = el.animate(
    [{ transform: `translateY(${tall - from}px)` }, { transform: `translateY(${tall - to}px)` }],
    { duration: MS, easing: EASE, fill: "forwards" },
  );
  a.finished.then(
    () => {
      // Together, so no frame shows the tall size without the slide.
      el.style.height = "";
      el.style.transform = "";
      a.cancel();
    },
    () => {}, // cancelled: whoever cancelled it sets the size
  );
  return to;
}
