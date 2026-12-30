// Road search for the "Find a place" box (11.79). Each state's road names are
// a static file next to the road squares (pipeline/tiles.py, names-XX.json);
// the app loads only the states it needs and searches on the device, like the
// town search, so nothing anyone types leaves it.

import { CELLS_BASE, DATA_BASE } from "./roadData";
import { haversineMi, type Bounds } from "./roads";
import { norm, type Places } from "./places";
import type { Spot } from "./spots";

type LL = [number, number];

/** [id, name, near, lng, lat, overall, square]. */
/** ID, name, town, lng, lat, Overall, square, and the map's other names for it if any (plan 177). */
type NameRow = [string, string, string, number, number, number, string, string[]?];

interface StateNames {
  rows: NameRow[];
  /** Each road's own name first, then its other names. */
  tokens: string[][][];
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
  /** For a nickname or another name: the road's name on the map. */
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

/** States kept in memory; a phone can't hold the whole country's names (about 306,000). */
const KEEP_STATES = 8;
const loaded = new Map<string, Promise<StateNames | null>>();
function loadState(st: string): Promise<StateNames | null> {
  let p = loaded.get(st);
  if (!p) {
    p = fetch(`${CELLS_BASE}/cells/names-${st}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<{ roads: NameRow[] }>) : null))
      .then((d) => (d ? { rows: d.roads, tokens: d.roads.map((r) => [r[1], ...(r[7] ?? [])].map(tokens)) } : null))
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
    const which = d.tokens[i].findIndex((t) => want.every((w) => t.some((h) => h.startsWith(w))));
    if (which < 0) continue;
    const have = d.tokens[i][which];
    const [id, mapName, nearTown, lng, lat, overall, cell, others] = d.rows[i];
    const name = which ? others![which - 1] : mapName;
    found.push({
      hit: { key: `rd:${id}`, id, name, near: nearTown, state: st, point: [lng, lat], cell, overall, ...(which ? { also: mapName } : {}) },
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

/** Roads people added that are on the public map (plan 129), matched like the rest: name starting with it first, then nearest. */
export function searchPublicRoads(spots: Spot[], typed: string, state: StateRow | null, near: LL, limit: number): Spot[] {
  const want = tokens(typed);
  if (want.join("").length < 3) return [];
  return spots
    .filter((s) => s.kind === "road" && (!state || (s.lng >= state[2] && s.lng <= state[4] && s.lat >= state[3] && s.lat <= state[5])))
    .map((s) => ({ s, have: tokens(s.name), dist: haversineMi(near, [s.lng, s.lat]) }))
    .filter((m) => want.every((w) => m.have.some((h) => h.startsWith(w))))
    .map((m) => ({ ...m, starts: want.every((w, k) => m.have[k]?.startsWith(w)) }))
    .sort((a, b) => Number(b.starts) - Number(a.starts) || a.dist - b.dist)
    .slice(0, limit)
    .map((m) => m.s);
}

/** [id, name on the map, near, state, lng, lat, overall, square]. */
type NickRow = [string, string, string, string, number, number, number, string];
/** `names`: what people call it, the first one shown. */
interface NickEntry { names: string[]; roads: NickRow[] }
interface NickIndex { nicknames: NickEntry[]; byways: NickEntry[] }

/** Roads shown for one search. */
const NICK_ROADS = 4;
const BYWAY_HITS = 3;
const FILLER = new Set(["the", "of", "a", "and"]);
/** "Devil's" and "devils" match each other. */
const nickTokens = (s: string) => tokens(s.replace(/['’]/g, "")).filter((w) => !FILLER.has(w));

let nickP: Promise<NickIndex | null> | null = null;
/**
 * The names people know roads by when the map has another one (13.5, plan 113):
 * "Tail of the Dragon" is Calderwood Highway (US 129). Hand-checked nicknames,
 * and the scenic byways from the map data; made by pipeline/nicknames.py. One
 * small file, loaded with the first search.
 */
function loadNicknames(): Promise<NickIndex | null> {
  nickP ??= fetch(`${DATA_BASE}/nicknames.json`)
    .then((r) => (r.ok ? (r.json() as Promise<NickIndex>) : null))
    .catch(() => null)
    .then((d) => {
      if (!d) nickP = null; // try again with the next search
      return d;
    });
  return nickP;
}

/** The entries with every typed word (each a word start): names starting with it first, then the best road. */
function matching(list: NickEntry[], want: string[], st: string | null, limit: number): RoadHit[] {
  return list
    .map((n) => {
      const hits = n.names.map(nickTokens).filter((have) => want.every((w) => have.some((h) => h.startsWith(w))));
      const roads = st ? n.roads.filter((r) => r[3] === st) : n.roads;
      return { n, roads, on: hits.length > 0, starts: hits.some((have) => want.every((w, k) => have[k]?.startsWith(w))) };
    })
    .filter((m) => m.on && m.roads.length > 0)
    .sort((a, b) => Number(b.starts) - Number(a.starts) || Math.max(...b.roads.map((r) => r[6])) - Math.max(...a.roads.map((r) => r[6])))
    .flatMap((m) => [...m.roads].sort((a, b) => b[6] - a[6]).map(([id, name, near, state, lng, lat, overall, cell]): RoadHit => (
      { key: `nick:${id}`, id, name: m.n.names[0], also: name, near, state, point: [lng, lat], cell, overall }
    )))
    .filter((h, i, all) => all.findIndex((x) => x.id === h.id) === i)
    .slice(0, limit);
}

/** Roads known by a nickname that matches what was typed, and scenic byways that do. In `st` only, if given. */
export async function searchNicknames(typed: string, st: string | null): Promise<{ nicknames: RoadHit[]; byways: RoadHit[] }> {
  const want = nickTokens(typed);
  const d = want.join("").length < 3 ? null : await loadNicknames();
  if (!d) return { nicknames: [], byways: [] };
  const nicknames = matching(d.nicknames, want, st, NICK_ROADS);
  const has = new Set(nicknames.map((h) => h.id));
  return { nicknames, byways: matching(d.byways, want, st, BYWAY_HITS + has.size).filter((h) => !has.has(h.id)).slice(0, BYWAY_HITS) };
}

/** "1234 Moon Lake Rd, Bossier City, LA": the street, and what follows it. Null if it doesn't start with a house number. */
export function parseAddress(typed: string): { street: string; rest: string } | null {
  const m = /^\s*\d+[a-z]?\s+([^,]+?)\s*(?:,\s*(.*))?$/i.exec(typed);
  if (!m || tokens(m[1]).join("").length < 3) return null;
  return { street: m[1], rest: (m[2] ?? "").trim() };
}

const STREET_TYPES = new Set([
  ...["road", "street", "highway", "avenue", "lane", "drive", "boulevard", "parkway", "court", "circle", "place", "trail",
    "terrace", "route", "expressway", "freeway", "turnpike", "crossing", "point"].map((w) => SHORT[w]),
  "loop", "way", "pike", "run", "sq", "square", "cv", "cove", "aly", "alley", "us", "sr", "cr", "fm",
]);
/** Kinds of road that go by a number. */
const NUMBERED = new Set(["hwy", "rte", "us", "sr", "cr", "fm"]);
const DIRECTIONS = new Set(["n", "s", "e", "w", "ne", "nw", "se", "sw"]);
/** A word that names the street, not its kind or its direction. */
const names = (w: string) => !STREET_TYPES.has(w) && !DIRECTIONS.has(w);

export interface Address {
  /** The number at the front: "505". A few roads really start with one ("33 Mile Loop Road"). */
  number: string;
  /** The street's words as the road search wants them, without a direction. */
  street: string;
  /** The town typed, and its state. */
  town: string;
  st: string | null;
  /** Says where the street is (a town, state or ZIP code), so it can be looked up. */
  where: boolean;
}

/**
 * A street address the way people type or paste it (plan 170), with or without
 * commas, a ZIP code, an apartment or a country: "505 travis st shreveport la",
 * "505 Travis St Apt 2, Shreveport, LA 71101, USA". Null if it isn't one.
 */
export function readAddress(typed: string, d: Places): Address | null {
  const m = /^\s*(\d+)(?:-\d+)?[a-z]?\s+(?:1\/2\s+)?(.+)$/i.exec(typed.replace(/[\s,]+(?:usa|u\.s\.a\.|united states(?: of america)?)[\s,]*$/i, ""));
  if (!m || !parseAddress(typed)) return null;
  let body = m[2].replace(/[\s,]+(?:(?:apt|unit|suite|ste)\.?\s*#?\s*(?:\w*\d\w*|[a-z])(?![\w'])|#\s*\w+)/i, "").replace(/[\s,]+$/, "");
  // A ZIP code at the end, but not the number of a road ("County Road 12345").
  const z = /^(.*?)([\s,]+)(\d{5})(?:-\d{4})?$/.exec(body);
  const zip = !!z && (z[2].includes(",") || !NUMBERED.has(tokens(z[1]).pop() ?? ""));
  if (z && zip) body = z[1];

  const inTown = (words: string[], st: string | null) => {
    const name = words.join(" ");
    return d.places.some((p, i) => (!st || p[1] === st) && (d.norm[i] === name || (/[/-]/.test(p[0]) && norm(p[0].split(/[/-]/)[0]) === name)));
  };
  /** Where a town starts in words with no comma before it: after the kind of street, a direction or a road number, or anywhere if a state follows. */
  const townAt = (words: string[], st: string | null) => {
    for (let i = 1; i < words.length; i++) {
      const head = tokens(words.slice(0, i).join(" "));
      const last = head[head.length - 1];
      if (head.some(names) && (st || !names(last) || /\d/.test(last)) && inTown(words.slice(i), st)) return i;
    }
    return -1;
  };
  const cut = (text: string, st: string | null): [string, string] => {
    const comma = text.indexOf(",");
    if (comma > 0) return [text.slice(0, comma), text.slice(comma + 1).replace(/^[\s,]+/, "").trim()];
    const words = norm(text).split(" ");
    const i = townAt(words, st);
    return i < 0 ? [text, ""] : [words.slice(0, i).join(" "), words.slice(i).join(" ")];
  };

  let { st, rest } = splitState(body, d.states);
  let [street, town] = cut(rest, st);
  // "12 Oak Ct" is a court and "12 Old Virginia" a street: without a comma, those need a street or a town before them to be the state.
  const end = norm(body).split(" ").pop()!;
  if (st && !town && !/,[^,]*$/.test(body) && (end === "ct" || end.length > 2) && !tokens(rest).some((w) => STREET_TYPES.has(w))) {
    st = null;
    rest = body;
    [street, town] = cut(rest, st);
  }
  const words = tokens(street);
  const kept = words.some(names) ? words.filter((w) => !DIRECTIONS.has(w)) : words;
  if (kept.join("").length < 3) return null;
  return { number: m[1], street: kept.join(" "), town, st, where: zip || !!st || !!town };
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
