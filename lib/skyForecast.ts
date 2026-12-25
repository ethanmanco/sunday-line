/** The two sky forecasts the site's own address passes on (app/api/sky): northern lights from NOAA, clouds from the National Weather Service. */
import type { Storm } from "./sky";

const HOUR = 3_600_000;

/** NOAA's three-hourly Kp list, from the last three hours on. */
export function stormFrom(list: unknown, now: number): Storm {
  if (!Array.isArray(list)) return [];
  return list
    .map((x: { time_tag?: unknown; kp?: unknown }): [number, number] => [Date.parse(`${String(x?.time_tag)}Z`), Number(x?.kp)])
    .filter(([ms, kp]) => ms > now - 3 * HOUR && ms < now + 48 * HOUR && kp >= 0 && kp <= 9);
}

export type Clouds = [from: number, to: number, percent: number][];
/** The Weather Service's sky cover: a value for each stretch of hours ("2027-01-03T06:00:00+00:00/PT3H"). */
export function cloudsFrom(grid: unknown, now: number): Clouds {
  const values = (grid as { properties?: { skyCover?: { values?: { validTime: string; value: number | null }[] } } })?.properties?.skyCover?.values;
  return (values ?? []).flatMap(({ validTime, value }): Clouds => {
    const [at, long] = String(validTime).split("/");
    const m = /^P(?:(\d+)D)?(?:T(\d+)H)?$/.exec(long ?? "");
    const from = Date.parse(at), to = from + ((+(m?.[1] ?? 0)) * 24 + +(m?.[2] ?? 0)) * HOUR;
    return m && value !== null && to > now && from < now + 48 * HOUR ? [[from, to, value]] : [];
  });
}
/** "Mostly clear", for these hours. Empty if nothing is known. */
export function cloudText(clouds: Clouds, from: number, to: number): string {
  let sum = 0, hours = 0;
  for (const [a, b, v] of clouds) {
    const h = Math.max(0, Math.min(b, to) - Math.max(a, from)) / HOUR;
    sum += v * h;
    hours += h;
  }
  if (!hours) return "";
  const p = sum / hours;
  return p < 15 ? "Clear" : p < 40 ? "Mostly clear" : p < 70 ? "Partly cloudy" : p < 90 ? "Mostly cloudy" : "Cloudy";
}

/** "35,-94": whole degrees, so it's an area about 60 miles across and never a spot. Null for anything else. */
export function areaIn(at: string | null): [number, number] | null {
  const m = /^(\d{2}),(-\d{2,3})$/.exec(at ?? "");
  return m && +m[1] >= 17 && +m[1] <= 72 && +m[2] >= -180 && +m[2] <= -65 ? [+m[1], +m[2]] : null;
}
