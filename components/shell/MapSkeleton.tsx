/** Four rings of streaks, each flying out from the middle after the one before (globals.css .map-skeleton). */
const RINGS = 4;
const STREAKS = 15;
const COLORS = ["#fbd44c", "#f27d3b", "#d4466a", "#9a3290", "#f5a524"];

/** The same spread every time, so the server's page and the browser's match. */
const spread = (n: number) => (n * 0.61803398875) % 1;

function streak(ring: number, i: number) {
  const n = ring * STREAKS + i + 1;
  const turn = ((i + spread(n * 3) * 0.8) / STREAKS + ring * 0.017) * Math.PI * 2;
  const from = 14 + spread(n * 7) * 16;
  const to = from + 7 + spread(n * 5) * 15;
  // A slight bend, so they read as roads and not as rain.
  const bend = (spread(n * 11) - 0.5) * 0.24;
  const at = (r: number, a: number) => `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
  return { d: `M${at(from, turn)}Q${at((from + to) / 2, turn + bend)} ${at(to, turn + bend * 0.4)}`, color: COLORS[n % COLORS.length], width: (0.25 + spread(n * 13) * 0.45).toFixed(2) };
}

/** What the map shows while it loads (plan 100): road light flying past, in the scores' colors, until the map arrives out of it. */
export default function MapSkeleton() {
  return (
    <div className="map-skeleton" aria-hidden="true">
      {Array.from({ length: RINGS }, (_, ring) => (
        <svg key={ring} viewBox="-50 -50 100 100" fill="none" strokeLinecap="round">
          {Array.from({ length: STREAKS }, (_, i) => {
            const s = streak(ring, i);
            return <path key={i} d={s.d} stroke={s.color} strokeWidth={s.width} />;
          })}
        </svg>
      ))}
    </div>
  );
}
