import { drivingAlerts, placesIn } from "@/lib/roadWeather";

// Weather alerts for the roads on the page (plan 137), from the National Weather
// Service (public domain, no key). Asked from here so it sees this server and not
// the person, and so one answer does for everyone looking at that road.

export const dynamic = "force-dynamic";

const FRESH_S = 300;

export async function GET(req: Request) {
  const places = placesIn(new URL(req.url).searchParams.get("at"));
  if (!places) return Response.json({ error: "bad" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const each = await Promise.all(places.map(async ([lat, lon]) => {
    try {
      const res = await fetch(`https://api.weather.gov/alerts/active?point=${lat},${lon}`, {
        headers: { Accept: "application/geo+json", "User-Agent": "road-alerts/1.0" },
        next: { revalidate: FRESH_S },
        signal: AbortSignal.timeout(8000),
      });
      return res.ok ? (((await res.json()) as { features?: never[] }).features ?? []) : null;
    } catch {
      return null;
    }
  }));
  if (each.every((x) => x === null)) return Response.json({ error: "failed" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  return Response.json({ alerts: drivingAlerts(each) }, { headers: { "Cache-Control": `public, max-age=60, s-maxage=${FRESH_S}` } });
}
