import { areaIn, cloudsFrom, stormFrom } from "@/lib/skyForecast";

// Forecasts for the Tonight card (plan 139), both public domain with no key: how
// strong the northern lights will be, the same for everyone, and with ?at= the
// clouds over an area. Asked from here so those services see this server.

export const dynamic = "force-dynamic";

const get = async (url: string, keep: number) => {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "sky-forecast/1.0" }, next: { revalidate: keep }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
};
const json = (body: unknown, keep: number) => Response.json(body, { headers: { "Cache-Control": `public, max-age=300, s-maxage=${keep}` } });

export async function GET(req: Request) {
  const at = new URL(req.url).searchParams.get("at");
  const place = areaIn(at);
  if (at !== null && !place) return Response.json({ error: "bad" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  try {
    if (!place) return json({ storm: stormFrom(await get("https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json", 1800), Date.now()) }, 1800);
    const point = (await get(`https://api.weather.gov/points/${place.join(",")}`, 86400)) as { properties?: { gridId?: string; gridX?: number; gridY?: number } };
    const { gridId, gridX, gridY } = point.properties ?? {};
    if (!/^[A-Z]{3}$/.test(gridId ?? "")) return json({ clouds: [] }, 3600);
    return json({ clouds: cloudsFrom(await get(`https://api.weather.gov/gridpoints/${gridId}/${Number(gridX)},${Number(gridY)}`, 1800), Date.now()) }, 1800);
  } catch {
    return Response.json({ error: "failed" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
