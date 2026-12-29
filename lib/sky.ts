/**
 * What's in the sky tonight (plan 139): meteor showers, eclipses, full moons and
 * the aurora, for one place. All but the aurora is worked out here, from the sun's
 * and moon's positions (Meeus, "Astronomical Algorithms", chapters 25 and 47), so
 * there is nothing to look up and no list to keep. Good to about a minute and a
 * hundredth of the sun's width.
 */

export type SkyKind = "solar-total" | "solar-ring" | "solar" | "lunar-total" | "lunar" | "aurora" | "meteor" | "supermoon" | "harvest" | "moon";

export interface SkyEvent {
  kind: SkyKind;
  /** "Quadrantid meteor shower". */
  name: string;
  /** On the pill: "Meteor shower tonight". */
  short: string;
  /** Higher is rarer: only one icon fits. */
  rank: number;
  /** The best of it, in ms. */
  from: number;
  to: number;
  /** From how early in the day to say so. */
  since: number;
  /** Rows for its card. */
  facts: [string, string][];
  note: string;
}

const DAY = 86_400_000, HOUR = 3_600_000, MIN = 60_000;
const RAD = Math.PI / 180;
const sin = (d: number) => Math.sin(d * RAD), cos = (d: number) => Math.cos(d * RAD);
const turn = (d: number) => ((d % 360) + 360) % 360;
/** -180 to 180. */
const half = (d: number) => turn(d + 180) - 180;

/** Centuries since 2000, in the even time the formulas use (about 70 seconds ahead of the clock). */
const centuries = (ms: number) => ((ms + 70_000) / DAY + 2440587.5 - 2451545) / 36525;

// D, M, M', F, then millionths of a degree and thousandths of a km.
const LON = [
  [0, 0, 1, 0, 6288774, -20905355], [2, 0, -1, 0, 1274027, -3699111], [2, 0, 0, 0, 658314, -2955968], [0, 0, 2, 0, 213618, -569925],
  [0, 1, 0, 0, -185116, 48888], [0, 0, 0, 2, -114332, -3149], [2, 0, -2, 0, 58793, 246158], [2, -1, -1, 0, 57066, -152138],
  [2, 0, 1, 0, 53322, -170733], [2, -1, 0, 0, 45758, -204586], [0, 1, -1, 0, -40923, -129620], [1, 0, 0, 0, -34720, 108743],
  [0, 1, 1, 0, -30383, 104755], [2, 0, 0, -2, 15327, 10321], [0, 0, 1, 2, -12528, 0], [0, 0, 1, -2, 10980, 79661],
  [4, 0, -1, 0, 10675, -34782], [0, 0, 3, 0, 10034, -23210], [4, 0, -2, 0, 8548, -21636], [2, 1, -1, 0, -7888, 24208],
  [2, 1, 0, 0, -6766, 30824], [1, 0, -1, 0, -5163, -8379], [1, 1, 0, 0, 4987, -16675], [2, -1, 1, 0, 4036, -12831],
  [2, 0, 2, 0, 3994, -10445], [4, 0, 0, 0, 3861, -11650], [2, 0, -3, 0, 3665, 14403], [0, 1, -2, 0, -2689, -7003],
  [2, 0, -1, 2, -2602, 0], [2, -1, -2, 0, 2390, 10056], [1, 0, 1, 0, -2348, 6322], [2, -2, 0, 0, 2236, -9884],
];
const LAT = [
  [0, 0, 0, 1, 5128122], [0, 0, 1, 1, 280602], [0, 0, 1, -1, 277693], [2, 0, 0, -1, 173237], [2, 0, -1, 1, 55413], [2, 0, -1, -1, 46271],
  [2, 0, 0, 1, 32573], [0, 0, 2, 1, 17198], [2, 0, 1, -1, 9266], [0, 0, 2, -1, 8822], [2, -1, 0, -1, 8216], [2, 0, -2, -1, 4324],
  [2, 0, 1, 1, 4200], [2, 1, 0, -1, -3359], [2, -1, -1, 1, 2463], [2, -1, 0, 1, 2211], [2, -1, -1, -1, 2065], [0, 1, -1, -1, -1870],
  [4, 0, -1, -1, 1828], [0, 1, 0, 1, -1794], [0, 0, 0, 3, -1749], [0, 1, -1, 1, -1565], [1, 0, 0, 1, -1491], [0, 1, 1, 1, -1475],
  [0, 1, 1, -1, -1410], [0, 1, 0, -1, -1344], [1, 0, 0, -1, -1335],
];

/** Where the sun and moon are: degrees along and off the sun's path, and km away. */
export function sunMoon(ms: number) {
  const t = centuries(ms);
  const L = 218.3164477 + 481267.88123421 * t - 0.0015786 * t * t;
  const D = 297.8501921 + 445267.1114034 * t - 0.0018819 * t * t;
  const M = 357.5291092 + 35999.0502909 * t - 0.0001536 * t * t;
  const A = 134.9633964 + 477198.8675055 * t + 0.0087414 * t * t;
  const F = 93.272095 + 483202.0175233 * t - 0.0036539 * t * t;
  const E = 1 - 0.002516 * t;
  let lon = 3958 * sin(119.75 + 131.849 * t) + 1962 * sin(L - F), lat = -2235 * sin(L) + 382 * sin(313.45 + 481266.484 * t) + 127 * sin(L - A) - 115 * sin(L + A), far = 0;
  for (const [d, m, a, f, l, r] of LON) {
    const at = d * D + m * M + a * A + f * F, e = E ** Math.abs(m);
    lon += l * e * sin(at);
    far += r * e * cos(at);
  }
  for (const [d, m, a, f, b] of LAT) lat += b * E ** Math.abs(m) * sin(d * D + m * M + a * A + f * F);
  const C = (1.914602 - 0.004817 * t) * sin(M) + (0.019993 - 0.000101 * t) * sin(2 * M) + 0.000289 * sin(3 * M);
  const e = 0.016708634 - 0.000042037 * t;
  const au = (1.000001018 * (1 - e * e)) / (1 + e * cos(M + C));
  return {
    // Seen from here: light takes eight minutes.
    sun: { lon: turn(280.46646 + 36000.76983 * t + C - 0.00569), lat: 0, km: au * 149597870.7 },
    moon: { lon: turn(L + lon / 1e6), lat: lat / 1e6, km: 385000.56 + far / 1000 },
  };
}
type Where = { lon: number; lat: number; km: number };
type Vec = [number, number, number];

const tilt = (ms: number) => 23.439291 - 0.0130042 * centuries(ms);
function vector({ lon, lat, km }: Where, ms: number): Vec {
  const e = tilt(ms), x = cos(lat) * cos(lon), y = cos(lat) * sin(lon), z = sin(lat);
  return [km * x, km * (y * cos(e) - z * sin(e)), km * (y * sin(e) + z * cos(e))];
}
/** How far the sky has turned over a place, in degrees. */
const skyTurn = (ms: number, lon: number) => turn(280.46061837 + 360.98564736629 * (ms / DAY + 2440587.5 - 2451545) + lon);
/** A place on the turning, slightly flat earth, in km. */
function ground(ms: number, [lon, lat]: LL): { at: Vec; up: Vec } {
  const s = skyTurn(ms, lon), n = 6378.137 / Math.sqrt(1 - 0.00669438 * sin(lat) ** 2);
  return { at: [n * cos(lat) * cos(s), n * cos(lat) * sin(s), n * 0.99330562 * sin(lat)], up: [cos(lat) * cos(s), cos(lat) * sin(s), sin(lat)] };
}
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const size = (a: Vec) => Math.sqrt(dot(a, a));
const from = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const between = (a: Vec, b: Vec) => Math.acos(Math.min(1, dot(a, b) / size(a) / size(b))) / RAD;

export type LL = [number, number];

/** How high something is, and which way, seen from a place. */
function look(v: Vec, ms: number, place: LL) {
  const g = ground(ms, place), d = from(v, g.at), far = size(d);
  const high = Math.asin(dot(d, g.up) / far) / RAD;
  const s = skyTurn(ms, place[0]);
  const east = -sin(s) * d[0] + cos(s) * d[1];
  const north = -sin(place[1]) * (cos(s) * d[0] + sin(s) * d[1]) + cos(place[1]) * d[2];
  return { high, way: turn(Math.atan2(east, north) / RAD) };
}
export const sunHigh = (ms: number, place: LL) => look(vector(sunMoon(ms).sun, ms), ms, place).high;
const moonLook = (ms: number, place: LL) => look(vector(sunMoon(ms).moon, ms), ms, place);

const WAYS = ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"];
const wayText = (deg: number) => WAYS[Math.round(deg / 45) % 8];

/** The moon's lead on the sun: 0 new, 180 full. */
const lead = (ms: number) => { const { sun, moon } = sunMoon(ms); return turn(moon.lon - sun.lon); };
/** The new (0) or full (180) moon nearest a time. */
export function phaseNear(ms: number, at: 0 | 180): number {
  let t = ms;
  for (let i = 0; i < 6; i++) t -= (half(lead(t) - at) / 360) * 29.530588 * DAY;
  return t;
}

const SUN_KM = 696000, MOON_KM = 1737.4;
const disc = (r: number, km: number) => Math.asin(r / km) / RAD;

/** A solar eclipse here near this new moon: how deep, when, and what kind. */
export function solarAt(newMoon: number, place: LL) {
  const at = (ms: number) => {
    const { sun, moon } = sunMoon(ms), g = ground(ms, place);
    const s = from(vector(sun, ms), g.at), m = from(vector(moon, ms), g.at);
    const rs = disc(SUN_KM, size(s)), rm = disc(MOON_KM, size(m)), apart = between(s, m);
    return { rs, rm, apart, deep: (rs + rm - apart) / (2 * rs), up: dot(s, g.up) / size(s) > -0.01 };
  };
  // More than this off the sun's path, nowhere on earth sees one.
  if (Math.abs(sunMoon(newMoon).moon.lat) > 1.6) return null;
  let best = 0, when = 0, start = 0, end = 0;
  for (let ms = newMoon - 4 * HOUR; ms < newMoon + 4 * HOUR; ms += MIN) {
    const a = at(ms);
    if (a.deep <= 0 || !a.up) continue;
    start ||= ms;
    end = ms;
    if (a.deep > best) { best = a.deep; when = ms; }
  }
  if (best < 0.02) return null;
  const a = at(when);
  return { kind: a.apart < a.rm - a.rs ? "solar-total" as const : a.apart < a.rs - a.rm ? "solar-ring" as const : "solar" as const, deep: best, when, start, end };
}

/** A lunar eclipse near this full moon: when the earth's dark shadow is on it, and all over it. */
export function lunarNear(full: number) {
  const at = (ms: number) => {
    const { sun, moon } = sunMoon(ms);
    const shadow = { lon: sun.lon + 180, lat: 0, km: 1 };
    const rm = disc(MOON_KM, moon.km), wide = 1.01 * disc(6378.137, moon.km) + disc(6378.137, sun.km) - disc(SUN_KM, sun.km);
    return (wide + rm - between(vector(shadow, ms), vector(moon, ms))) / (2 * rm);
  };
  if (Math.abs(sunMoon(full).moon.lat) > 1.2) return null;
  let start = 0, end = 0, totalFrom = 0, totalTo = 0, deep = 0, when = full;
  for (let ms = full - 3 * HOUR; ms < full + 3 * HOUR; ms += MIN) {
    const d = at(ms);
    if (d > deep) { deep = d; when = ms; }
    if (d > 0) { start ||= ms; end = ms; }
    if (d >= 1) { totalFrom ||= ms; totalTo = ms; }
  }
  return deep >= 0.02 ? { deep, when, start, end, totalFrom, totalTo } : null;
}

/** The big ones, by where the sun is when they peak: the same every year. Radiant in degrees, and meteors an hour at best. */
const SHOWERS: { name: string; peak: number; ra: number; dec: number; rate: number }[] = [
  { name: "Quadrantid", peak: 283.15, ra: 230, dec: 49, rate: 80 },
  { name: "Lyrid", peak: 32.32, ra: 271, dec: 34, rate: 18 },
  { name: "Eta Aquariid", peak: 45.5, ra: 338, dec: -1, rate: 50 },
  { name: "Perseid", peak: 140, ra: 48, dec: 58, rate: 100 },
  { name: "Orionid", peak: 208, ra: 95, dec: 16, rate: 20 },
  { name: "Geminid", peak: 262.2, ra: 112, dec: 33, rate: 150 },
];

/** Noon by the sun, where the place is, at the start of the night this time belongs to: mornings go with the night before. */
export const nightOf = (ms: number, lon: number) => {
  const by = (lon / 15) * HOUR;
  return Math.floor((ms + by - DAY / 2) / DAY) * DAY + DAY / 2 - by;
};
/** The evening's date, as "2027-01-03". */
export const nightDate = (noon: number, lon: number) => new Date(noon + (lon / 15) * HOUR).toISOString().slice(0, 10);

/** When the sun gets this low in the evening, and back up to it in the morning. Null if it never does. */
export function darkness(noon: number, place: LL, below = -12): [number, number] | null {
  let a = 0, b = 0;
  for (let ms = noon; ms <= noon + DAY; ms += 10 * MIN) if (sunHigh(ms, place) < below) { a ||= ms; b = ms; }
  return a ? [a, b] : null;
}

const clock = (ms: number, tz?: string, exact = false) => {
  const at = new Date(exact ? ms : Math.round(ms / HOUR) * HOUR);
  return at.toLocaleTimeString("en-US", { hour: "numeric", ...(exact ? { minute: "2-digit" } : {}), timeZone: tz });
};

function shower(noon: number, place: LL, tz?: string): SkyEvent | null {
  const night = noon + DAY / 2;
  // The sun moves about a degree a day.
  const s = SHOWERS.find((x) => Math.abs(half(sunMoon(night).sun.lon - 0.0137 * ((night - 946728000000) / DAY / 365.25) - x.peak)) < 1.2);
  const dark = s && darkness(noon, place);
  if (!s || !dark) return null;
  const heart = vectorAt(s.ra, s.dec);
  const high = (ms: number) => look(heart, ms, place).high;
  let top = 0, best = 0;
  for (let ms = dark[0]; ms <= dark[1]; ms += 10 * MIN) { const h = high(ms); if (h > top) { top = h; best = ms; } }
  if (top < 15) return null;
  // The one night whose best hour is nearest the peak.
  if (Math.abs(half(sunMoon(best).sun.lon - 0.0137 * ((best - 946728000000) / DAY / 365.25) - s.peak)) > 0.51) return null;
  let a = 0, b = 0;
  for (let ms = dark[0]; ms <= dark[1]; ms += 10 * MIN) if (sin(Math.max(0, high(ms))) > 0.6 * sin(top)) { a ||= ms; b = ms; }
  const mid = (a + b) / 2, moon = moonLook(mid, place).high > 0 || moonLook(b, place).high > 0 ? (1 - cos(lead(mid))) / 2 : 0;
  return {
    kind: "meteor", name: `${s.name} meteor shower`, short: "Meteor shower tonight", rank: 40 + s.rate / 20, from: a, to: b, since: noon,
    facts: [
      ["Best time", `${b > dark[1] - 30 * MIN ? `${clock(a, tz)} to dawn` : `${clock(a, tz)} to ${clock(b, tz)}`}`],
      ["Look", high(mid) > 65 ? "Straight up" : wayText(look(heart, mid, place).way)],
      ["Moon", moon < 0.03 ? "Dark sky" : moon < 0.25 ? "Thin, so a dark sky" : moon < 0.65 ? "Up, some glare" : "Bright, hides the faint ones"],
    ],
    note: "Away from town lights you'll see the most.",
  };
}
const vectorAt = (ra: number, dec: number): Vec => [1e12 * cos(dec) * cos(ra), 1e12 * cos(dec) * sin(ra), 1e12 * sin(dec)];

/** Is this the closest full moon of its year? */
const closest = (full: number) => {
  const year = new Date(full).getUTCFullYear(), far = sunMoon(full).moon.km;
  for (let i = -13; i <= 13; i++) {
    const other = phaseNear(full + i * 29.530588 * DAY, 180);
    if (i && new Date(other).getUTCFullYear() === year && sunMoon(other).moon.km < far) return false;
  }
  return true;
};
/** The full moon nearest the first day of fall, about September 22. */
const isHarvest = (full: number) => Math.abs(half(sunMoon(full).sun.lon - 180)) < 14.8;

function moons(noon: number, place: LL, tz?: string): SkyEvent[] {
  const out: SkyEvent[] = [];
  const full = phaseNear(noon + DAY / 2, 180);
  if (full < noon || full >= noon + DAY) return out;
  let rise = 0;
  for (let ms = noon; ms < noon + DAY && !rise; ms += 5 * MIN) if (moonLook(ms, place).high > -0.6) rise = ms;
  const down = darkness(noon, place, -0.8);
  const kind = closest(full) ? "supermoon" as const : isHarvest(full) ? "harvest" as const : "moon" as const;
  const name = { supermoon: "Biggest full moon of the year", harvest: "Harvest moon", moon: "Full moon" }[kind];
  if (rise) out.push({
    kind, name, short: kind === "supermoon" ? "Supermoon tonight" : `${name} tonight`, rank: kind === "moon" ? 10 : kind === "harvest" ? 20 : 25,
    from: rise, to: down?.[1] ?? noon + DAY * 0.75, since: noon,
    facts: [["Rises", `About ${clock(rise, tz, true)}`], ["Look", wayText(moonLook(rise, place).way)]],
    note: "It looks its biggest just as it comes up.",
  });
  const e = lunarNear(full);
  if (e) {
    // Only the part of it with the moon up here.
    let a = 0, b = 0, total = false;
    for (let ms = e.start; ms <= e.end; ms += MIN) if (moonLook(ms, place).high > 0) { a ||= ms; b = ms; total ||= ms >= e.totalFrom && ms <= e.totalTo; }
    if (a && b - a >= 15 * MIN) {
      const best = Math.min(b, Math.max(a, e.when));
      out.push({
        kind: total ? "lunar-total" : "lunar", name: `${total ? "Total" : "Partial"} lunar eclipse`, short: "Lunar eclipse tonight", rank: total ? 70 : 45,
        from: a, to: b, since: noon,
        facts: [["Starts", clock(a, tz, true)], total ? ["All red", `${clock(Math.max(a, e.totalFrom), tz, true)} to ${clock(Math.min(b, e.totalTo), tz, true)}`] : ["Deepest", clock(best, tz, true)], ["Look", wayText(moonLook(best, place).way)]],
        note: "Safe to look at, and easy to see even in town.",
      });
    }
  }
  return out;
}

function sunEclipse(noon: number, place: LL, now: number, tz?: string): SkyEvent[] {
  const fresh = phaseNear(noon + DAY / 2, 0);
  if (fresh < noon - 4 * HOUR || fresh > noon + 1.7 * DAY) return [];
  const e = solarAt(fresh, place);
  // Said from the evening before: the night that ends that morning, or that day itself.
  if (!e || e.when < noon || e.when >= noon + 1.5 * DAY) return [];
  const today = nightOf(e.when + DAY / 2, place[0]) === nightOf(now + DAY / 2, place[0]);
  const since = nightOf(e.when - DAY / 2, place[0]);
  return [{
    kind: e.kind, name: `${{ "solar-total": "Total", "solar-ring": "Ring", solar: "Partial" }[e.kind]} solar eclipse`, short: `Solar eclipse ${today ? "today" : "tomorrow"}`,
    rank: e.kind === "solar-total" ? 100 : e.kind === "solar-ring" ? 80 : 60, from: e.start, to: e.end, since,
    facts: [["Starts", clock(e.start, tz, true)], ["Deepest", clock(e.when, tz, true)], ["Ends", clock(e.end, tz, true)], ["Sun covered", `${Math.min(100, Math.round(e.deep * 100))}% across`]],
    note: "Never look without eclipse glasses. Sunglasses don't protect your eyes.",
  }];
}

/** The aurora forecast: how strong (Kp, 0 to 9) for each three hours. */
export type Storm = [ms: number, kp: number][];
/** How far north a place is by the earth's magnet, which is what the aurora follows. */
const magnetic = ([lon, lat]: LL) => Math.asin(sin(lat) * sin(80.8) + cos(lat) * cos(80.8) * cos(lon + 72.7)) / RAD;
function aurora(noon: number, place: LL, storm: Storm, tz?: string): SkyEvent | null {
  const dark = darkness(noon, place);
  if (!dark) return null;
  const north = magnetic(place);
  let best: [number, number] | null = null;
  for (const s of storm) if (s[0] + 3 * HOUR > dark[0] && s[0] < dark[1] && s[1] > (best?.[1] ?? 0)) best = s;
  // Where it reaches overhead for that strength (NOAA's table), and about five degrees on, low in the north.
  if (!best || best[1] < (north > 60 ? 4 : 5) || north < 66.5 - 2.05 * best[1] - 5) return null;
  const over = north >= 66.5 - 2.05 * best[1];
  const a = Math.max(dark[0], best[0]), b = Math.min(dark[1], best[0] + 3 * HOUR);
  return {
    kind: "aurora", name: "Northern lights", short: "Northern lights tonight", rank: north > 60 ? 35 : 90, from: dark[0], to: dark[1], since: noon,
    facts: [["Best chance", `${clock(a, tz)} to ${clock(b, tz)}`], ["Look", over ? "Up, and to the north" : "Low in the north"], ["Strength", `${Math.round(best[1])} of 9`]],
    note: "A forecast, so it can fizzle or surprise. A phone camera sees more than your eyes.",
  };
}

/** Everything tonight at a place, rarest first. `tz`: for tests; otherwise times are on this device's clock. */
export function skyTonight(now: number, place: LL, storm: Storm = [], tz?: string): SkyEvent[] {
  const noon = nightOf(now, place[0]);
  return [...sunEclipse(noon, place, now, tz), ...moons(noon, place, tz), shower(noon, place, tz), aurora(noon, place, storm, tz)]
    .filter((e): e is SkyEvent => !!e && now >= e.since && now < e.to)
    .sort((a, b) => b.rank - a.rank);
}
/** A quiet line for a page, not the pill: full moons come every month. */
export const isRare = (e: SkyEvent) => e.kind !== "moon";

/** The next thing after tonight, within two months. */
export function skyNext(now: number, place: LL): { name: string; at: number } | null {
  const noon = nightOf(now, place[0]);
  for (let d = 1; d <= 60; d++) {
    const day = noon + d * DAY;
    const e = [...sunEclipse(day, place, day, undefined).filter((x) => x.from < day + DAY), ...moons(day, place), shower(day, place)].filter((x) => !!x).sort((a, b) => b!.rank - a!.rank)[0];
    // In the middle of a sentence: only the showers have names of their own.
    if (e) return { name: e.kind === "meteor" ? e.name : e.name[0].toLowerCase() + e.name.slice(1), at: e.kind.startsWith("solar") ? e.from : day };
  }
  return null;
}

/** The rarest thing each night in the middle of the country, for the loading screen, which can't work it out: { "2027-01-03": "meteor" }. */
export function skyNights(now: number, days = 200): Record<string, SkyKind> {
  const out: Record<string, SkyKind> = {}, place: LL = [-96, 38.5];
  for (let d = 0; d < days; d++) {
    const noon = nightOf(now, place[0]) + d * DAY;
    // At six in the evening, so an eclipse shows the day it comes and not once it's over.
    const e = skyTonight(noon + 6 * HOUR, place)[0];
    if (e) out[nightDate(noon, place[0])] = e.kind;
  }
  return out;
}

/** Light from towns near a place: people, fading with distance (Walker's law). */
export function townLight([lon, lat]: LL, towns: [string, string, number, number, number][]): number {
  let sum = 0;
  const wide = 69 * cos(lat);
  for (const [, , x, y, people] of towns) {
    const dx = (x - lon) * wide, dy = (y - lat) * 69;
    if (Math.abs(dx) < 60 && Math.abs(dy) < 60) sum += people / (dx * dx + dy * dy + 4) ** 1.25;
  }
  return sum;
}
