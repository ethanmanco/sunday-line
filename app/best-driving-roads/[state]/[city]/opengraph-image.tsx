import { ImageResponse } from "next/og";
import { cityBySlug, cityPages } from "@/lib/cityPages";
import { OG_SIZE, ogFonts, StateCard } from "@/lib/ogImage";
import { loadCities } from "@/lib/serverData";
import { stateSlug } from "@/lib/statePages";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Best driving and motorcycle roads near a city, from Sunday Line";
export const dynamicParams = false;

export async function generateStaticParams() {
  return cityPages(await loadCities()).map((c) => ({ state: stateSlug(c.state), city: c.slug }));
}

export default async function Image({ params }: { params: Promise<{ state: string; city: string }> }) {
  const { state, city } = await params;
  const [file, fonts] = await Promise.all([loadCities(), ogFonts()]);
  const c = cityBySlug(file, state, city);
  if (!c) return new Response("Not found", { status: 404 });
  return new ImageResponse(
    <StateCard name={c.label} drivers={c.drivers} within={c.miles} roads={c.roads.map((r) => ({ ...r.road, name: r.title }))} />,
    { ...OG_SIZE, fonts },
  );
}
