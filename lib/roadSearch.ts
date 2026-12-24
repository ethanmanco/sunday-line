// Road search for the "Find a place" box (11.79). Each state's road names are
// a static file next to the road squares (pipeline/tiles.py, names-XX.json);
// the app loads only the states it needs and searches on the device, like the
// town search, so nothing anyone types leaves it.

import { CELLS_BASE } from "./roadData";
import { haversineMi, type Bounds } from "./roads";
import { norm } from "./places";

type LL = [number, number];

/** [id, name, near, lng, lat, overall, square]. */
type NameRow = [string, string, string, number, number, number, string];

interface StateNames {
  rows: NameRow[];
  tokens: string[][];
}

export interface RoadHit {
  key: string;
  id: string;
  name: string;
  near: string;
  state: string;
  point: LL;
  cell: string;
  overall: number;
  /** For a nickname: the road's name on the map. */
  also?: string;
}

// Street words people write both ways: "Rd" and "Road" match each other.
const SHORT: Record<string, string> = {
  road: "rd", street: "st", highway: "hwy", avenue: "ave", lane: "ln", drive: "dr", boulevard: "blvd",
  parkway: "pkwy", court: "ct", circle: "cir", place: "pl", trail: "trl", terrace: "ter",
  north: "n", south: "s", east: "e", west: "w", route: "rte", mountain: "mtn", mount: "mt", saint: "st",
  expressway: "expy", freeway: "fwy", turnpike: "tpke", crossing: "xing", point: "pt", junction: "jct",
};

export function tokens(s: string): string[] {
  const words = norm(s).replace(/\bcounty road\b/g, "cr").replace(/\bfarm to market\b/g, "fm").split(" ").filter(Boolean);
  return words.map((w) => SHORT[w] ?? w);
}

/** States kept in memory; a phone can't hold the whole country's names (about 215,000). */
const KEEP_STATES = 8;
const loaded = new Map<string, Promise<StateNames | null>>();
function loadState(st: string): Promise<StateNames | null> {
  let p = loaded.get(st);
  if (!p) {
    p = fetch(`${CELLS_BASE}/cells/names-${st}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<{ roads: NameRow[] }>) : null))
      .then((d) => (d ? { rows: d.roads, tokens: d.roads.map((r) => tokens(r[1])) } : null))
      .catch(() => {
        loaded.delete(st);
        return null;
      });
  }
  // Most recently used last; the oldest go (the browser's own cache still has the file).
  loaded.delete(st);
  loaded.set(st, p);
  for (const old of loaded.keys()) {
    if (loaded.size <= KEEP_STATES) break;
    loaded.delete(old);
  }
  return p;
}

interface Found {
  hit: RoadHit;
  starts: boolean;
  dist: number;
}

/** Best first, and roads with the same name near the same town once. */
function best(found: Found[], limit: number): Found[] {
  found.sort((a, b) => Number(b.starts) - Number(a.starts) || a.dist - b.dist || b.hit.overall - a.hit.overall);
  const seen = new Set<string>();
  const out: Found[] = [];
  for (const f of found) {
    const k = `${f.hit.name}|${f.hit.near}|${f.hit.state}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(f);
    if (out.length >= limit) break;
  }
  return out;
}

async function searchState(want: string[], st: string, near: LL, limit: number): Promise<Found[]> {
  const d = await loadState(st);
  if (!d) return [];
  const found: Found[] = [];
  for (let i = 0; i < d.rows.length; i++) {
    const have = d.tokens[i];
    if (!want.every((w) => have.some((h) => h.startsWith(w)))) continue;
    const [id, name, nearTown, lng, lat, overall, cell] = d.rows[i];
    found.push({
      hit: { key: `rd:${id}`, id, name, near: nearTown, state: st, point: [lng, lat], cell, overall },
      starts: want.every((w, k) => have[k]?.startsWith(w)),
      dist: haversineMi(near, [lng, lat]),
    });
  }
  return best(found, limit);
}

/** States loaded at a time while looking farther out. */
const BATCH = 4;
/** Past the second batch, wait this long first, so a word still being typed doesn't download the country (about 6 MB). */
const PAUSE_MS = 500;

/**
 * Roads whose name has every typed word (each a word start, any order), best
 * match first: the name starting with what was typed, then nearest to `near`,
 * then the higher score. Looks through `states` a few at a time, in order,
 * until there are enough (12.5: a zoomed-out view used to search only the
 * states at its center). `found` gets the results so far; it returns false to stop.
 */
export async function searchRoads(
  typed: string, states: string[], near: LL, limit: number, found: (hits: RoadHit[], more: boolean) => boolean,
): Promise<void> {
  const want = tokens(typed);
  if (!want.length || want.join("").length < 3 || !states.length) {
    found([], false);
    return;
  }
  let all: Found[] = [];
  for (let k = 0; k < states.length; k += BATCH) {
    if (k >= 2 * BATCH) {
      await new Promise((r) => setTimeout(r, k === 2 * BATCH ? PAUSE_MS : 0));
      if (!found(all.map((f) => f.hit), true)) return;
    }
    const batch = await Promise.all(states.slice(k, k + BATCH).map((st) => searchState(want, st, near, limit)));
    all = best([...all, ...batch.flat()], limit);
    const more = all.length < limit && k + BATCH < states.length;
    if (!found(all.map((f) => f.hit), more) || !more) return;
  }
}

interface Nickname {
  /** What people call it, the first one shown. */
  names: string[];
  /** Each piece: its state, its route number as the road's name has it, and a point on it. */
  parts: { st: string; ref: string[]; at: LL }[];
}

/**
 * Famous roads people know by a name the map doesn't have (13.5): "Tail of the
 * Dragon" is Calderwood Highway (US 129) on the map. Found from anywhere, not
 * only in view. Pieces are matched by route number and place, not by road ID,
 * so a rebuild doesn't break them.
 */
export const NICKNAMES: Nickname[] = [
  { names: ["Tail of the Dragon", "The Dragon", "Deals Gap"], parts: [{ st: "TN", ref: ["US 129"], at: [-83.996, 35.542] }] },
  { names: ["Pig Trail"], parts: [{ st: "AR", ref: ["AR 23"], at: [-93.795, 35.812] }] },
  { names: ["Arkansas Dragon"], parts: [{ st: "AR", ref: ["AR 123"], at: [-93.085, 35.765] }] },
  { names: ["Moonshiner 28"], parts: [{ st: "NC", ref: ["NC 28"], at: [-83.92, 35.466] }] },
  { names: ["The Snake", "Snake 421"], parts: [{ st: "TN", ref: ["US 421"], at: [-82.056, 36.566] }] },
  { names: ["Back of the Dragon"], parts: [{ st: "VA", ref: ["VA 16"], at: [-81.502, 36.844] }] },
  {
    names: ["Twisted Sisters", "Three Sisters"],
    parts: [
      { st: "TX", ref: ["RM 335"], at: [-100.018, 29.883] },
      { st: "TX", ref: ["RM 336"], at: [-99.764, 29.755] },
      { st: "TX", ref: ["RM 337"], at: [-99.907, 29.756] },
      { st: "TX", ref: ["RM 337"], at: [-99.585, 29.756] },
    ],
  },
  { names: ["Devil's Backbone"], parts: [{ st: "TX", ref: ["RM 32"], at: [-98.196, 29.935] }] },
  { names: ["The Diamondback"], parts: [{ st: "NC", ref: ["NC 226A", "NC 226 Alternate"], at: [-82.073, 35.812] }] },
  { names: ["The Rattler"], parts: [{ st: "NC", ref: ["NC 209"], at: [-82.876, 35.76] }] },
  { names: ["Devil's Highway"], parts: [{ st: "AZ", ref: ["US 191"], at: [-109.296, 33.647] }] },
];

/** How far a piece's point may be from where the road's own point is now, in miles. */
const NICK_MI = 5;
const FILLER = new Set(["the", "of", "a"]);
/** "Devil's" and "devils" match each other. */
const nickTokens = (s: string) => tokens(s.replace(/['’]/g, "")).filter((w) => !FILLER.has(w));

const hasRef = (name: string, ref: string) => new RegExp(`(^|[^A-Za-z0-9])${ref}([^A-Za-z0-9]|$)`).test(name);

/** Roads known by a nickname that has every typed word (each a word start). In `st` only, if given. */
export async function searchNicknames(typed: string, st: string | null): Promise<RoadHit[]> {
  const want = nickTokens(typed);
  if (!want.length || want.join("").length < 3) return [];
  const parts = NICKNAMES.filter((n) => n.names.some((nm) => {
    const have = nickTokens(nm);
    return want.every((w) => have.some((h) => h.startsWith(w)));
  })).flatMap((n) => n.parts.filter((p) => !st || p.st === st).map((p) => ({ name: n.names[0], ...p })));
  const found = await Promise.all(parts.map(async (p): Promise<RoadHit | null> => {
    const d = await loadState(p.st);
    if (!d) return null;
    let pick: NameRow | null = null;
    let pickMi = NICK_MI;
    for (const r of d.rows) {
      if (!p.ref.some((ref) => hasRef(r[1], ref))) continue;
      const m = haversineMi(p.at, [r[3], r[4]]);
      if (m < pickMi || (pick && m === pickMi && r[5] > pick[5])) [pick, pickMi] = [r, m];
    }
    if (!pick) return null;
    const [id, name, near, lng, lat, overall, cell] = pick;
    return { key: `nick:${id}`, id, name: p.name, also: name, near, state: p.st, point: [lng, lat], cell, overall };
  }));
  const seen = new Set<string>();
  return found.filter((h): h is RoadHit => !!h && !seen.has(h.id) && !!seen.add(h.id));
}

/** "1234 Moon Lake Rd, Bossier City, LA": the street, and what follows it. Null if it doesn't start with a house number. */
export function parseAddress(typed: string): { street: string; rest: string } | null {
  const m = /^\s*\d+[a-z]?\s+([^,]+?)\s*(?:,\s*(.*))?$/i.exec(typed);
  if (!m || tokens(m[1]).join("").length < 3) return null;
  return { street: m[1], rest: (m[2] ?? "").trim() };
}

type StateRow = [string, string, number, number, number, number];

/**
 * Every state, in the order to search: the ones whose box overlaps the view
 * (or holds `center`, without a view) first, nearest `center` first; then the
 * rest, nearest first. Zoomed in on one county, a road in another state is
 * still found: searchRoads stops once it has enough, so the far states only
 * load when the near ones come up short.
 */
export function statesForView(states: StateRow[], view: Bounds | null, center: LL): string[] {
  const [w, s, e, n] = view ?? [center[0], center[1], center[0], center[1]];
  const inView = (b: StateRow) => b[2] <= e && b[4] >= w && b[3] <= n && b[5] >= s;
  // Degrees from the center to the state's box (0 inside it), then to its middle.
  const gap = (b: StateRow) => Math.hypot(Math.max(b[2] - center[0], 0, center[0] - b[4]), Math.max(b[3] - center[1], 0, center[1] - b[5]));
  const mid = (b: StateRow) => Math.hypot((b[2] + b[4]) / 2 - center[0], (b[3] + b[5]) / 2 - center[1]);
  return [...states]
    .sort((a, b) => Number(inView(b)) - Number(inView(a)) || gap(a) - gap(b) || mid(a) - mid(b))
    .map((b) => b[1]);
}

export const viewCenter = (v: Bounds): LL => [(v[0] + v[2]) / 2, (v[1] + v[3]) / 2];

const ABBR = /^[a-z]{2}$/;

/** A state at the end of what was typed ("Moon Lake Rd, LA", "moon lake la", "... Louisiana"), and the rest. */
export function splitState(typed: string, states: StateRow[]): { st: string | null; rest: string } {
  const comma = typed.lastIndexOf(",");
  if (comma > 0) {
    const tail = norm(typed.slice(comma + 1));
    const named = states.find((s) => s[1].toLowerCase() === tail || norm(s[0]) === tail);
    if (named) return { st: named[1], rest: typed.slice(0, comma) };
  }
  const words = norm(typed).split(" ");
  const last = words[words.length - 1];
  if (words.length > 1 && ABBR.test(last)) {
    const named = states.find((s) => s[1].toLowerCase() === last);
    if (named) return { st: named[1], rest: words.slice(0, -1).join(" ") };
  }
  const q = norm(typed);
  for (const s of states) {
    const sn = norm(s[0]);
    if (words.length > sn.split(" ").length && q.endsWith(" " + sn)) return { st: s[1], rest: q.slice(0, -sn.length - 1) };
  }
  return { st: null, rest: typed };
}
