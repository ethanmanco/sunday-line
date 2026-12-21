/**
 * Easter eggs (plan 28). Small, hidden, and harmless: nothing here changes
 * data, and each one only shows something for a few seconds.
 *
 * 1. Sunday drive: tap a road's name 7 times on its road page and a little
 *    car drives that road (lib/sundayDrive.ts). (First the logo, but each logo
 *    tap also sends the map home.)
 * 2. The end of the road: a road-end sign after the last road pill, only when
 *    at least three roads are in view (ItemCards).
 * 3. The glovebox: at the bottom of the full list, keep pulling up.
 * 4. Search replies: a few phrases in the search box get an answer.
 */

/** Taps on a road's name in a row that start the Sunday drive. */
export const DRIVE_TAPS = 7;
/** Taps further apart than this start the count again (ms). */
export const TAP_GAP = 1200;
/** The road-end sign shows only with at least this many roads in the pills. */
export const END_SIGN_MIN = 3;

/** Things in the glovebox, drawn as little pictures (components/shell/GloveItems.tsx). */
export type GloveItem = "map" | "fries" | "sunglasses" | "gauge" | "ticket" | "coins" | "pick" | "manual" | "tree" | "cassette" | "keys";

/** What tips out each time: three things. */
export const GLOVEBOX: readonly (readonly GloveItem[])[] = [
  ["map", "tree", "coins"],
  ["fries", "sunglasses", "ticket"],
  ["gauge", "ticket", "pick"],
  ["cassette", "keys", "coins"],
  ["manual", "pick", "sunglasses"],
  ["map", "cassette", "fries"],
];

/** A different glovebox find from the last one. */
export function gloveboxFind(last: readonly GloveItem[] | null, rnd = Math.random): readonly GloveItem[] {
  const pool = GLOVEBOX.filter((g) => g !== last);
  return pool[Math.floor(rnd() * pool.length) % pool.length];
}

export type SearchEgg = { say: string; sunday?: boolean };

const REPLIES: [RegExp, SearchEgg][] = [
  [/^are we there yet$/, { say: "Not yet. That's the point." }],
  [/^(take the )?shortcut$/, { say: "There are no shortcuts on a Sunday." }],
  [/^(take )?the long way( home)?$/, { say: "Always take it." }],
  [/^sunday$/, { say: "Good morning. It's a Sunday somewhere.", sunday: true }],
];

/** What the search box says back to a phrase, if anything. Whole phrases only. */
export function searchEgg(q: string): SearchEgg | null {
  const v = q.trim().toLowerCase().replace(/[?!.,']/g, "").replace(/\s+/g, " ");
  for (const [re, egg] of REPLIES) if (re.test(v)) return egg;
  return null;
}

type LL = [number, number];

/** Rough distance in meters between two points (fine for animating along a road). */
function meters(a: LL, b: LL): number {
  const k = Math.PI / 180;
  const x = (b[0] - a[0]) * k * Math.cos(((a[1] + b[1]) / 2) * k);
  const y = (b[1] - a[1]) * k;
  return Math.hypot(x, y) * 6371000;
}

/** Distance from the start to each point, in meters. */
export function runningLength(coords: LL[]): number[] {
  const out = [0];
  for (let i = 1; i < coords.length; i++) out.push(out[i - 1] + meters(coords[i - 1], coords[i]));
  return out;
}

/** Where along the road `d` meters from the start is, which way it faces (degrees from north), and how many points it has passed. */
export function pointAlong(coords: LL[], run: number[], d: number): { at: LL; bearing: number; passed: number } {
  const total = run[run.length - 1];
  const t = Math.max(0, Math.min(total, d));
  let i = 1;
  while (i < run.length - 1 && run[i] < t) i++;
  const a = coords[i - 1];
  const b = coords[i] ?? a;
  const span = run[i] - run[i - 1];
  const f = span > 0 ? (t - run[i - 1]) / span : 0;
  const at: LL = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  const k = Math.PI / 180;
  const bearing = (Math.atan2((b[0] - a[0]) * Math.cos(a[1] * k), b[1] - a[1]) / k + 360) % 360;
  return { at, bearing, passed: i };
}

/**
 * How far the drive egg's car turns its nose into a corner, in degrees
 * (plan 65): the road's change of heading over `span` meters either side of
 * `d`. Gentle bends (under 10 degrees) don't drift; a hairpin tops out at 40.
 * Positive for a right-hand turn (the nose swings right, past the road's own bearing).
 */
export function driftAngle(coords: LL[], run: number[], d: number, span = 40): number {
  const total = run[run.length - 1];
  if (total < span) return 0;
  const before = pointAlong(coords, run, Math.max(0, d - span)).bearing;
  const after = pointAlong(coords, run, Math.min(total, d + span)).bearing;
  const turn = ((after - before + 540) % 360) - 180;
  const size = Math.min(40, Math.max(0, Math.abs(turn) - 10) * 0.6);
  return Math.sign(turn) * size;
}
