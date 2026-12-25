import { tripRequest } from "@/lib/tripRequest";

// Good roads along the way (plan 121): the one part that needs a routing engine.
// Passes a trip's points on to openrouteservice (HeiGIT, on OpenStreetMap) with
// the site's key, so the key stays here and the service sees this server, not the
// person's address. Nothing about a trip is kept or logged.
//
// Settings (Vercel project, server only):
//   ORS_API_KEY   a free key from https://account.heigit.org/signup
//   ORS_API_BASE  only for testing: another address that answers the same way

export const dynamic = "force-dynamic";

const API = "https://api.heigit.org/openrouteservice";

/** A small square around a spot, a little wider than a camera counts from (lib/cameras.ts), so no street beside it is used. */
const HALF_M = 33;
function squareAt([x, y]: [number, number]): [number, number][][] {
  const dy = HALF_M / 111_320, dx = dy / Math.cos((y * Math.PI) / 180);
  return [[[x - dx, y - dy], [x + dx, y - dy], [x + dx, y + dy], [x - dx, y + dy], [x - dx, y - dy]]];
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** Asks from one address in the last minute, on this server: one trip is three or four, and going around cameras a few for each leg. In memory only. */
const MAX_A_MINUTE = 40;
const asks = new Map<string, { n: number; until: number }>();
function tooMany(who: string): boolean {
  const now = Date.now();
  if (asks.size > 2000) for (const [k, v] of asks) if (v.until < now) asks.delete(k);
  const a = asks.get(who);
  if (!a || a.until < now) {
    asks.set(who, { n: 1, until: now + 60_000 });
    return false;
  }
  return ++a.n > MAX_A_MINUTE;
}

export async function POST(req: Request) {
  const key = process.env.ORS_API_KEY?.trim();
  if (!key) return json({ error: "off" }, 503);
  // For this site's own page, not a free routing service for others.
  if (req.headers.get("sec-fetch-site") !== "same-origin") return json({ error: "bad" }, 403);
  if (tooMany(req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "")) return json({ error: "busy" }, 429);

  const text = await req.text();
  let body: unknown = null;
  try {
    body = text.length <= 12_000 ? JSON.parse(text) : null;
  } catch {
    // Not JSON: refused below.
  }
  const asked = tripRequest(body);
  if (!asked) return json({ error: "bad" }, 400);

  const post = (path: string, data: unknown) =>
    fetch(`${process.env.ORS_API_BASE?.trim() || API}/v2/${path}/driving-car`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: key },
      body: JSON.stringify(data),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  try {
    const res = asked.kind === "route"
      // Any distance to the nearest road: a small town's point can be a field.
      ? await post("directions", { coordinates: asked.points, radiuses: [-1], preference: "fastest", instructions: false,
        ...(asked.avoid ? { options: { avoid_polygons: { type: "MultiPolygon", coordinates: asked.avoid.map(squareAt) } } } : {}) })
      : await post("matrix", { locations: asked.points, metrics: ["duration"] });
    if (!res.ok) {
      // 403 is the day's limit (or a bad key), 429 the minute's; 404 is no way there.
      const error = res.status === 429 ? "busy" : res.status === 403 || res.status === 401 ? "limit" : res.status === 404 ? "no-way" : "failed";
      return json({ error }, error === "no-way" ? 404 : 502);
    }
    const d = await res.json();
    if (asked.kind === "table") {
      const minutes = (d.durations as (number | null)[][]).map((row) => row.map((s) => (s === null ? null : Math.round(s / 6) / 10)));
      return json({ minutes });
    }
    const way = d.routes[0];
    return json({ line: way.geometry, minutes: way.summary.duration / 60, miles: way.summary.distance / 1609.344, at: way.way_points });
  } catch {
    return json({ error: "failed" }, 502);
  }
}
