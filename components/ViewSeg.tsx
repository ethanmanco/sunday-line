"use client";

import { useLayoutEffect, useRef } from "react";
import type { View } from "@/lib/roads";

const SHORT: Partial<Record<View, string>> = { drivers: "Driver's" };

/**
 * The road types as one glass capsule (plan 28, like an iPhone segmented
 * control): a lens slides to the one you're on. `opens`: tapping that one again
 * opens the list (the app's top bar), so it shows a small arrow.
 */
export default function ViewSeg({ views, current, onPick, opens = false }: { views: { key: View; label: string; hint?: string }[]; current: View | null; onPick: (key: View) => void; opens?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const lens = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = () => {
      const b = el.querySelector<HTMLElement>('button[aria-pressed="true"]');
      const l = lens.current;
      if (!l) return;
      el.dataset.placed = "";
      l.style.opacity = b ? "1" : "0";
      if (b) {
        l.style.left = `${b.offsetLeft}px`;
        l.style.width = `${b.offsetWidth}px`;
      }
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [current, views.length]);
  return (
    <div ref={box} className="view-seg" role="group" aria-label="Which roads">
      <span ref={lens} className="view-lens" aria-hidden="true" />
      {views.map((v) => {
        const on = v.key === current;
        const label = SHORT[v.key] ?? v.label;
        return (
          <button
            key={v.key}
            type="button"
            aria-pressed={on}
            aria-label={on && opens ? `${v.label}. Tap again for the list` : v.label}
            title={on && opens ? "Show the list" : v.hint}
            onClick={() => onPick(v.key)}
          >
            {label}
            {on && opens && <span className="view-more" aria-hidden="true">&#9662;</span>}
          </button>
        );
      })}
    </div>
  );
}
