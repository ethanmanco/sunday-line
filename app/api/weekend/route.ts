import { hadNice, halfAreaIn, niceDays, pastWeekends, weekendOf, type NiceWeekend } from "@/lib/niceWeekend";

// Whether the coming weekend is a good one for a drive near ?at= (plan 141):
// the National Weather Service's forecast, and NOAA's Regional Climate Centers
// for the last two weekends. Both are public with no key, and asked from here so
// they see this server. No days for "nothing to say".

export const dynamic = "force-dynamic";

const get = async (url: string, keep: number): Promise<unknown> => {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "weekend-forecast/1.0" }, next: { revalidate: keep }, signal: AbortSignal.timeout(8000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
};
const json = (body: NiceWeekend) => Response.json(body, { headers: { "Cache-Control": "public, max-age=600, s-maxage=1800" } });

type Point = { properties?: { gridId?: string; gridX?: number; gridY?: number; timeZone?: string } } | null;

export async function GET(req: Request) {
  const at = halfAreaIn(new URL(req.url).searchParams.get("at"));
  if (!at) return Response.json({ error: "bad" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const now = Date.now();
  try {
    // A half degree by the coast or the border can miss the forecast; the whole one beside it may not.
    for (const [lat, lon] of [at, at.map(Math.round)]) {
      const p = ((await get(`https://api.weather.gov/points/${lat},${lon}`, 86400)) as Point)?.properties;
      const tz = p?.timeZone;
      if (!p || !tz || !/^[A-Z]{3}$/.test(p.gridId ?? "")) continue;
      const past = weekendOf(now, tz) && pastWeekends(now, tz);
      if (!past) return json({ days: [], tz });
      const days = niceDays(await get(`https://api.weather.gov/gridpoints/${p.gridId}/${Number(p.gridX)},${Number(p.gridY)}`, 1800), tz, now);
      if (!days.length) return json({ days, tz });
      const ask = JSON.stringify({ loc: `${lon},${lat}`, sdate: past.from, edate: past.to, grid: "1", elems: [{ name: "maxt" }, { name: "pcpn" }] });
      // Not known counts as nothing to say: this is only worth a pill when it's the first in a while.
      const had = hadNice(await get(`https://data.rcc-acis.org/GridData?params=${encodeURIComponent(ask)}`, 21600));
      return json({ days: had === false ? days : [], tz });
    }
    return json({ days: [], tz: "UTC" });
  } catch {
    return Response.json({ error: "failed" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
