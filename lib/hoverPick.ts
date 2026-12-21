/**
 * Which road the mouse is on, with a little room around each line (plan 65).
 *
 * Roads are only a few pixels wide, so the cursor slipped off them. Each road
 * now counts as hovered within HOVER_PX of its middle, and where two roads'
 * rooms overlap the closer one wins, so the room never reaches over a
 * neighbor. The road already lit keeps the light a few pixels farther
 * (KEEP_PX) unless another road is clearly closer, so it doesn't flicker.
 */
type Pt = { x: number; y: number };

export const HOVER_PX = 8;
export const KEEP_PX = 11;
/** How much closer another road has to be to take the light from the lit one. */
export const SWITCH_PX = 3;

/** Distance in pixels from p to the polyline pts. */
export function distToLine(p: Pt, pts: Pt[]): number {
  if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y);
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return best;
}

/** The road to light, given each nearby road's distance from the cursor and the one lit now. */
export function pickHover(near: Map<string, number>, lit: string | null): string | null {
  let id: string | null = null;
  let d = Infinity;
  for (const [k, v] of near) {
    if (v < d) {
      id = k;
      d = v;
    }
  }
  const litD = lit != null ? near.get(lit) : undefined;
  if (lit != null && litD != null && litD <= KEEP_PX && (id === lit || d > litD - SWITCH_PX)) return lit;
  return d <= HOVER_PX ? id : null;
}
