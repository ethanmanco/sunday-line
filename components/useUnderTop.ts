import { useLayoutEffect, useState, type RefObject } from "react";

/** Between a card and the controls above it: the same as from the Overall box to the list. */
const GAP = 10;

/** Where something goes to sit right under the search and whatever pills are there: pixels from the map's top, or null until known. */
export function useUnderTop(ref: RefObject<HTMLElement | null>, on: boolean): number | null {
  const [top, setTop] = useState<number | null>(null);
  useLayoutEffect(() => {
    const map = ref.current?.closest(".shell-map");
    if (!on || !map) return setTop(null);
    const place = () => {
      const from = map.getBoundingClientRect().top;
      const bars = [...map.querySelectorAll(":scope > .map-top-left > *, :scope > .map-top-left .map-top-chips > *, :scope > .app-bar > *")];
      setTop(bars.reduce((low, el) => (el.matches(".map-top-chips") ? low : Math.max(low, el.getBoundingClientRect().bottom - from)), 0) + GAP);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [ref, on]);
  return top;
}
