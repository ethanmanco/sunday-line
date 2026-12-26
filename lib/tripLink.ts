import type { Places } from "./places";
import { norm } from "./places";
import type { TripPlace } from "./tripTo";

/**
 * A trip in a link someone shares (plans 160 and 163):
 *
 *   /trip/knoxville-tn/asheville-nc/60                      two towns and the minutes to spare
 *   /trip/knoxville-tn/asheville-nc/60/55-<road>-<road>     and what it adds, and the roads picked
 *
 * In the address, so the link's preview can show the trip. Only towns: never a
 * street address, a road someone typed, or where they are. The first kind of
 * link (/trip#knoxville-tn/asheville-nc/60) still works.
 */
export interface LinkedTrip {
  from: string;
  to: string;
  extra: number;
  /** Minutes the picked roads add, when the sender's trip was exactly these two towns. */
  added: number | null;
  roads: string[];
}

const TOWN = "[a-z0-9-]+-[a-z]{2}";
const ROAD = "[a-f0-9]{12}";
const LINK = new RegExp(`^(${TOWN})/(${TOWN})(?:/(\\d{1,3})(?:/(?:(\\d{1,3})-)?(${ROAD}(?:-${ROAD}){0,3}))?)?/?$`, "i");

/** Read the part after "/trip/" or "/trip#"; null if it isn't a trip. */
export function readTrip(link: string): LinkedTrip | null {
  const m = LINK.exec(link);
  if (!m) return null;
  return {
    from: m[1].toLowerCase(),
    to: m[2].toLowerCase(),
    extra: Math.min(180, Math.max(15, Math.round(Number(m[3] ?? 30) / 15) * 15)),
    added: m[4] ? Number(m[4]) : null,
    roads: m[5] ? [...new Set(m[5].toLowerCase().split("-"))] : [],
  };
}

/** The trip a page was opened with. */
export const linkedTrip = (at: { pathname: string; hash: string }): LinkedTrip | null =>
  readTrip(at.hash.slice(1)) ?? readTrip(at.pathname.replace(/^\/trip\//, ""));

/** What goes after "/trip/" for a trip. */
export const writeTrip = (t: LinkedTrip): string =>
  [t.from, t.to, t.extra, ...(t.roads.length ? [[...(t.added === null ? [] : [t.added]), ...t.roads].join("-")] : [])].join("/");

/** The town a link names, the biggest if a state has two. */
export function linkedTown(d: Places, name: string): TripPlace | null {
  const town = name.slice(0, -3).replaceAll("-", " "), st = name.slice(-2).toUpperCase();
  const i = d.places.findIndex((p, n) => p[1] === st && (d.norm[n] ?? norm(p[0])) === town);
  return i < 0 ? null : { label: `${d.places[i][0]}, ${st}`, point: [d.places[i][2], d.places[i][3]] };
}

/** How a link names a place, and whether that's the place itself or only the nearest town to it. */
export function townFor(d: Places, p: TripPlace): { slug: string; label: string; exact: boolean } | null {
  let best: { slug: string; label: string } | null = null;
  let far = Infinity;
  const k = Math.cos((p.point[1] * Math.PI) / 180);
  for (let i = 0; i < d.places.length; i++) {
    const [name, st, x, y] = d.places[i];
    const off = Math.hypot((x - p.point[0]) * k, y - p.point[1]);
    if (off >= far) continue;
    const slug = `${(d.norm[i] ?? norm(name)).replaceAll(" ", "-")}-${st.toLowerCase()}`;
    // A name two towns share opens the bigger one: only that one can be linked.
    const opens = linkedTown(d, slug);
    if (!opens || opens.point[0] !== x || opens.point[1] !== y) continue;
    [far, best] = [off, { slug, label: opens.label }];
  }
  return best && { ...best, exact: far < 1e-6 && !p.road && !p.line };
}
