/**
 * A good weekend for a drive (plan 141): dry, mild, mostly clear and not windy,
 * by the National Weather Service's forecast, and said only when neither of the
 * last two weekends had such a day (NOAA's Regional Climate Centers).
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The limits, in degrees F, percent and mph. */
const COOL = 60, HOT = 84, RAIN = 20, CLOUD = 55, WIND = 18, WET_INCHES = 0.02;
/** The hours that matter, on the place's clock, and when it's too late in the day to say so. */
const FROM = 9, TO = 18, LATE = 15;

export interface NiceDay {
  /** "2026-12-26", a Saturday or a Sunday. */
  date: string;
  high: number;
  rain: number;
  cloud: number;
}
export interface NiceWeekend {
  days: NiceDay[];
  tz: string;
}

/** The date, weekday (0 is Sunday) and hour on a place's clock. */
export function placeTime(ms: number, tz: string): { date: string; weekday: number; hour: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(ms).map((x) => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, weekday: new Date(`${date}T12:00Z`).getUTCDay(), hour: +p.hour };
}

const shift = (date: string, days: number) => new Date(Date.parse(`${date}T12:00Z`) + days * DAY).toISOString().slice(0, 10);

/** The Saturday and Sunday to look at, from Thursday on. Null earlier in the week. */
export function weekendOf(now: number, tz: string): [string, string] | null {
  const { date, weekday } = placeTime(now, tz);
  if (weekday > 0 && weekday < 4) return null;
  const sat = shift(date, weekday === 0 ? -1 : 6 - weekday);
  return [sat, shift(sat, 1)];
}

type Values = { validTime: string; value: number | null }[];
type Grid = { properties?: Record<string, { values?: Values } | undefined> };
/** A layer's values over the hours asked for. Each covers a stretch: "2027-01-03T06:00:00+00:00/PT3H". */
function during(grid: Grid, layer: string, hours: number[]): number[] {
  const spans = (grid.properties?.[layer]?.values ?? []).flatMap(({ validTime, value }) => {
    const [at, long] = String(validTime).split("/");
    const m = /^P(?:(\d+)D)?(?:T(\d+)H)?$/.exec(long ?? "");
    const from = Date.parse(at);
    return m && typeof value === "number" ? [[from, from + (+(m[1] ?? 0) * 24 + +(m[2] ?? 0)) * HOUR, value]] : [];
  });
  return hours.flatMap((h) => spans.find(([a, b]) => h >= a && h < b)?.[2] ?? []);
}

/** The nice days of the coming weekend in the Weather Service's own grid (Celsius and km/h). */
export function niceDays(grid: unknown, tz: string, now: number): NiceDay[] {
  const weekend = weekendOf(now, tz);
  if (!weekend) return [];
  const hours: Record<string, number[]> = {};
  for (let ms = Math.floor(now / HOUR) * HOUR; ms < now + 5 * DAY; ms += HOUR) {
    const t = placeTime(ms, tz);
    if (weekend.includes(t.date) && t.hour >= FROM && t.hour < TO) (hours[t.date] ??= []).push(ms);
  }
  return weekend.flatMap((date) => {
    const at = hours[date] ?? [];
    const [heat, wet, sky, wind] = ["maxTemperature", "probabilityOfPrecipitation", "skyCover", "windSpeed"].map((l) => during(grid as Grid, l, at));
    // Part of a forecast isn't enough to promise a nice day on.
    if (!heat.length || [wet, sky, wind].some((x) => x.length < Math.max(3, at.length * 0.7))) return [];
    const day = { date, high: Math.round(Math.max(...heat) * 1.8 + 32), rain: Math.round(Math.max(...wet)), cloud: Math.round(sky.reduce((a, b) => a + b, 0) / sky.length) };
    return day.high >= COOL && day.high <= HOT && day.rain <= RAIN && day.cloud < CLOUD && Math.max(...wind) / 1.609 < WIND ? [day] : [];
  });
}

/** The days to ask about for "first in two weeks": from the Saturday two weeks before this one to last Sunday. */
export function pastWeekends(now: number, tz: string): { from: string; to: string } | null {
  const w = weekendOf(now, tz);
  return w && { from: shift(w[0], -14), to: shift(w[0], -6) };
}
/** Whether one of those weekends had a dry, mild day. Null when it isn't known. */
export function hadNice(answer: unknown): boolean | null {
  const rows = (answer as { data?: unknown })?.data;
  if (!Array.isArray(rows)) return null;
  const days = rows.filter((r): r is [string, number, number] => {
    const weekday = new Date(`${String(r?.[0])}T12:00Z`).getUTCDay();
    // Missing days come as -999.
    return (weekday === 0 || weekday === 6) && Number(r[1]) > -90 && Number(r[2]) >= 0;
  });
  return days.length < 3 ? null : days.some(([, high, rain]) => high >= COOL && high <= HOT && rain < WET_INCHES);
}

/** The days still worth saying: not over, and today only until the middle of the afternoon. */
export function daysLeft(w: NiceWeekend, now: number): NiceDay[] {
  const t = placeTime(now, w.tz);
  return w.days.filter((d) => d.date > t.date || (d.date === t.date && t.hour < LATE));
}
export const dayName = (date: string) => (new Date(`${date}T12:00Z`).getUTCDay() === 0 ? "Sunday" : "Saturday");
/** On the pill and its card. */
export function niceText(w: NiceWeekend, left: NiceDay[], now: number): string {
  if (left.length > 1) return "Great weekend for a drive";
  const today = placeTime(now, w.tz).date;
  if (left[0].date === today) return "Great day for a drive";
  return `${left[0].date === shift(today, 1) ? "Tomorrow" : dayName(left[0].date)} looks great for a drive`;
}
export const skyWord = (cloud: number) => (cloud < 15 ? "sunny" : cloud < 40 ? "mostly sunny" : "partly sunny");

/** "35.5,-94": half degrees, so it's an area about 30 miles across and never a spot. Null for anything else. */
export function halfAreaIn(at: string | null): [number, number] | null {
  const m = /^(\d{2}(?:\.5)?),(-\d{2,3}(?:\.5)?)$/.exec(at ?? "");
  return m && +m[1] >= 17 && +m[1] <= 72 && +m[2] >= -180 && +m[2] <= -65 ? [+m[1], +m[2]] : null;
}
