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
