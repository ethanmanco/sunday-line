/**
 * National Weather Service alerts that matter on a drive (plan 137). The site's
 * own server asks for them (app/api/weather), a few minutes old at most.
 */
export interface RoadAlert {
  event: string;
  /** When it starts and ends, in the place's own time ("2026-12-25T16:00:00-08:00"). */
  from: string | null;
  until: string | null;
  /** 0 is the most serious. */
  rank: number;
  /** Which of the places asked about it covers. */
  at: number[];
}

interface Feature {
  properties?: { event?: string; severity?: string; status?: string; messageType?: string; onset?: string | null; effective?: string | null; ends?: string | null; expires?: string | null };
}

/** Snow, ice, floods, wind, fog, storms, fire: not heat, frost on the garden, air quality, or anything at sea. */
const DRIVING = /winter|snow|ice storm|icy|blizzard|freezing|sleet|flood|wind|fog|smoke|thunderstorm|tornado|dust|hurricane|tropical storm|storm surge|fire warning|avalanche|debris|landslide|tsunami|evacuation|ashfall|volcano|road|travel/i;
const NOT_DRIVING = /marine|small craft|gale|surf|rip current|coastal|lakeshore|lake wind|wind chill|test/i;
const RANK: Record<string, number> = { Extreme: 0, Severe: 1, Moderate: 2 };

/** The alerts for a drive from each place's answer: one of each kind, the most serious first. */
export function drivingAlerts(places: (Feature[] | null)[], now = Date.now()): RoadAlert[] {
  const out = new Map<string, RoadAlert>();
  places.forEach((features, i) => features?.forEach(({ properties: p }) => {
    if (!p?.event || p.status !== "Actual" || p.messageType === "Cancel" || !DRIVING.test(p.event) || NOT_DRIVING.test(p.event)) return;
    const from = p.onset ?? p.effective ?? null, until = p.ends ?? p.expires ?? null;
    if (until && Date.parse(until) <= now) return;
    const rank = RANK[p.severity ?? ""] ?? 3;
    const had = out.get(p.event);
    if (!had) return void out.set(p.event, { event: p.event, from, until, rank, at: [i] });
    if (!had.at.includes(i)) had.at.push(i);
    had.rank = Math.min(had.rank, rank);
    if (from && (!had.from || Date.parse(from) < Date.parse(had.from))) had.from = from;
    if (until && (!had.until || Date.parse(until) > Date.parse(had.until))) had.until = until;
  }));
  return [...out.values()].sort((a, b) => a.rank - b.rank || a.event.localeCompare(b.event));
}

/** "Fri 4 PM", on the place's own clock: the time as written, not this device's. */
function clock(iso: string): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(iso);
  if (!m) return "";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  const h = +m[4];
  return `${day} ${h % 12 || 12}${m[5] === "00" ? "" : `:${m[5]}`} ${h < 12 ? "AM" : "PM"}`;
}

/** "Until Fri 4 PM", or "Fri 6 PM to Sat 4 AM" for one still to come. */
export function alertWhen(a: Pick<RoadAlert, "from" | "until">, now = Date.now()): string {
  const later = a.from && Date.parse(a.from) > now;
  if (later) return a.until ? `${clock(a.from!)} to ${clock(a.until)}` : `From ${clock(a.from!)}`;
  return a.until ? `Until ${clock(a.until)}` : "Now";
}

/** The most places one page asks about: every road of a day route. */
export const MAX_PLACES = 20;

/** "35.94,-92.12;36.01,-93.2", checked: places in the US, to about half a mile. Null for anything else. */
export function placesIn(at: string | null): [number, number][] | null {
  const list = at?.split(";") ?? [];
  if (!list.length || list.length > MAX_PLACES) return null;
  const out = list.map((p) => /^(\d{2}\.\d{2}),(-\d{2,3}\.\d{2})$/.exec(p)).map((m) => m && ([+m[1], +m[2]] as [number, number]));
  return out.every((p) => p && p[0] >= 17 && p[0] <= 72 && p[1] >= -180 && p[1] <= -65) ? (out as [number, number][]) : null;
}

/** The same, for asking. */
export const placesAsk = (points: [number, number][]) => points.slice(0, MAX_PLACES).map(([x, y]) => `${y.toFixed(2)},${x.toFixed(2)}`).join(";");
