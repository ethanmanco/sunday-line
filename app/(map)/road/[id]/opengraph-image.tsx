import { ImageResponse } from "next/og";
import { OG_SIZE, ogFonts, RoadCard } from "@/lib/ogImage";
import { findRoad } from "@/lib/serverData";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Road preview from Sunday Line";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [road, fonts] = await Promise.all([findRoad(id), ogFonts()]);
  if (!road) return new Response("Not found", { status: 404 });
  // The CDN keeps the finished picture for a week; a new deploy starts over (12.8).
  return new ImageResponse(<RoadCard road={road} />, { ...OG_SIZE, fonts, headers: { "Cache-Control": "public, max-age=86400, s-maxage=604800" } });
}
