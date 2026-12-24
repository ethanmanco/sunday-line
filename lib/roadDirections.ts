/**
 * Directions to a road (plan 120). They used to end right where the road starts,
 * so the app said "you've arrived" at the junction without saying which way to
 * turn, and nothing said where the road ends. Now the first stop is a little way
 * down the road, so the app has to call the turn onto it, and the last is the
 * far end. Only one stop, because each one can need a tap on Continue in the car.
 *
 * Tried on 24 random roads with a routing engine: it drove 23 of them end to end.
 * With only the far end it drove 14, and with a stop halfway 19.
 */
import { directionsLinks, haversineMi } from "./roads";

type LL = [number, number];

/** How far past the turn the stop is, in miles: far enough that it can't be the junction, or a road beside it. */
const PAST_TURN_MI = 0.3;

/** The point this many miles along a line. */
export function pointAlong(line: LL[], miles: number): LL {
  let left = miles;
  for (let i = 1; i < line.length; i++) {
    const leg = haversineMi(line[i - 1], line[i]);
    if (leg >= left && leg > 0) {
      const t = left / leg;
      return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
    }
    left -= leg;
  }
  return line[line.length - 1];
}

/** Just past the turn onto the road: `end` 0 is where its line starts, 1 where it ends. */
export function pastTurn(line: LL[], end: 0 | 1): LL {
  const way = end ? [...line].reverse() : line;
  const miles = way.slice(1).reduce((a, p, i) => a + haversineMi(way[i], p), 0);
  return pointAlong(way, Math.min(PAST_TURN_MI, miles / 5));
}

const ll = (p: LL) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`;

/** Links that drive the whole road from this end, or only get onto it. Waze takes one place, so it always gets the second. */
export function roadLinks(line: LL[], end: 0 | 1, whole: boolean): { label: string; href: string }[] {
  const on = pastTurn(line, end);
  const to = directionsLinks(on);
  if (!whole) return to;
  const far = end ? line[0] : line[line.length - 1];
  return [
    { label: "Google Maps", href: `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${ll(far)}&waypoints=${ll(on)}` },
    { label: "Apple Maps", href: `https://maps.apple.com/directions?destination=${ll(far)}&waypoint=${ll(on)}&mode=driving` },
    to[2],
  ];
}
