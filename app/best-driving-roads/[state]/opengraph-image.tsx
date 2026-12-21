import { ImageResponse } from "next/og";
import { OG_SIZE, ogFonts, StateCard } from "@/lib/ogImage";
import { loadStates } from "@/lib/serverData";
import { stateBySlug, statePages } from "@/lib/statePages";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Best driving and motorcycle roads in a state, from Sunday Line";
export const dynamicParams = false;

export async function generateStaticParams() {
  return statePages(await loadStates()).map((s) => ({ state: s.slug }));
}

export default async function Image({ params }: { params: Promise<{ state: string }> }) {
  const { state } = await params;
  const [file, fonts] = await Promise.all([loadStates(), ogFonts()]);
  const s = stateBySlug(file, state);
  if (!s) return new Response("Not found", { status: 404 });
  return new ImageResponse(<StateCard name={s.name} drivers={s.drivers} roads={s.roads} />, { ...OG_SIZE, fonts });
}
