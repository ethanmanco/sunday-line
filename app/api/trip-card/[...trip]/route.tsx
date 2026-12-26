import { ImageResponse } from "next/og";
import { OG_SIZE, ogFonts, TripCard, tripSquares } from "@/lib/ogImage";
import { roadsInSquares } from "@/lib/serverData";
import { tripPreview } from "@/lib/tripPreview";

/** The preview picture for a shared trip (plan 163). */
export async function GET(_: Request, { params }: { params: Promise<{ trip: string[] }> }) {
  const [trip, fonts] = await Promise.all([params.then((p) => tripPreview(p.trip)), ogFonts()]);
  if (!trip) return new Response("Not found", { status: 404 });
  // Kept like a road's picture: a week on the CDN, and a new deploy starts over.
  return new ImageResponse(<TripCard trip={trip} around={await roadsInSquares(tripSquares(trip))} />, { ...OG_SIZE, fonts, headers: { "Cache-Control": "public, max-age=86400, s-maxage=604800" } });
}
