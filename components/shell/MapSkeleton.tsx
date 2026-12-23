import { useEffect, useRef } from "react";

/** Rings of strands, each flying out from the middle after the one before (globals.css .map-skeleton). */
const RINGS = 8;
const STRANDS = 24;
const COLORS = ["#fbd44c", "#f27d3b", "#d4466a", "#9a3290", "#f5a524", "#fbd44c"];
/** Near ones bright and wide, far ones thin: one color's strands in a ring share a width, so a ring is six paths and not 24. */
const WIDTHS = [0.62, 0.4, 0.5, 0.34, 0.26, 0.18];

/** The same spread every time, so the server's page and the browser's match. */
const spread = (n: number) => (n * 0.61803398875) % 1;

function strand(ring: number, i: number) {
  const n = ring * STRANDS + i + 1;
  const turn = ((i + spread(n * 3) * 0.9) / STRANDS + spread(ring + 1)) * Math.PI * 2;
  const from = 11 + spread(n * 7) * 22;
  const to = Math.min(48, from + 5 + spread(n * 5) ** 2 * 24);
  // A slight bend, so they read as roads and not as rain.
  const bend = (spread(n * 11) - 0.5) * 0.24;
  const at = (r: number, a: number) => `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
  return `M${at(from, turn)}Q${at((from + to) / 2, turn + bend)} ${at(to, turn + bend * 0.4)}`;
}

/** How long the strands wait to fade in, and how long that takes, in ms: the same as warp-in in globals.css. */
const WAIT = 1200;
const FADE = 400;

/** What the map shows while it loads (plans 100, 104): road light flying past, in the scores' colors, until the map arrives out of it. */
export default function MapSkeleton() {
  const strands = useRef<HTMLDivElement>(null);
  // The page drops frames while it starts up and again as the map is made, and a
  // fade on the clock would be over by the next one. So step it by the frames that
  // get drawn. If starting takes longer than WAIT, the stylesheet has already begun it.
  useEffect(() => {
    const fade = strands.current?.getAnimations?.()[0];
    if (!fade || Number(fade.currentTime ?? 0) >= WAIT) return;
    fade.pause();
    let at = WAIT, last = 0, frame = 0;
    const step = (now: number) => {
      if (last) at += Math.min(now - last, 40);
      last = now;
      if (at >= WAIT + FADE) return fade.finish();
      fade.currentTime = at;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      fade.play();
    };
  }, []);
  return (
    <div className="map-skeleton" aria-hidden="true">
      <div ref={strands}>
        {Array.from({ length: RINGS }, (_, ring) => (
          <svg key={ring} viewBox="-50 -50 100 100" fill="none" strokeLinecap="round">
            {COLORS.map((color, c) => (
              <path key={c} stroke={color} strokeWidth={WIDTHS[(c + ring) % WIDTHS.length]} d={Array.from({ length: STRANDS / COLORS.length }, (_, k) => strand(ring, k * COLORS.length + c)).join("")} />
            ))}
          </svg>
        ))}
      </div>
    </div>
  );
}
