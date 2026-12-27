import { addressAsked, addressHits } from "@/lib/address";
import { askLimit } from "@/lib/askLimit";

// Street addresses for the trip form (plan 151) and the map's search (plan 170), from the US Census Bureau's
// geocoder (public domain, no key). Asked from here so it sees this server and
// not the person. A POST, so an address is never in this site's own web address
// or logs, and nothing is kept.

export const dynamic = "force-dynamic";

const API = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress";

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

const tooMany = askLimit(20);

export async function POST(req: Request) {
  // For this site's own page, not a free lookup for others.
  if (req.headers.get("sec-fetch-site") !== "same-origin") return json({ error: "bad" }, 403);
  if (tooMany(req)) return json({ error: "busy" }, 429);
  const text = await req.text();
  let body: unknown = null;
  try {
    body = text.length <= 1000 ? JSON.parse(text) : null;
  } catch {
    // Not JSON: refused below.
  }
  const address = addressAsked(body);
  if (!address) return json({ error: "bad" }, 400);
  try {
    const res = await fetch(`${API}?${new URLSearchParams({ address, benchmark: "Public_AR_Current", format: "json" })}`, {
      headers: { Accept: "application/json", "User-Agent": "address-lookup/1.0" },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    // 400 is an address it can't read, the same to a person as one it doesn't know.
    if (res.status === 400) return json({ hits: [] });
    if (!res.ok) return json({ error: "failed" }, 502);
    return json({ hits: addressHits(await res.json()) });
  } catch {
    return json({ error: "failed" }, 502);
  }
}
