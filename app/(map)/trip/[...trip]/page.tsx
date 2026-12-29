import type { Metadata } from "next";
import { redirect } from "next/navigation";
import TripPlanner from "@/components/TripPlanner";
import { roadHeading } from "@/lib/nicknames";
import { OG_SIZE } from "@/lib/ogImage";
import { townOnly, tripLine, tripPreview } from "@/lib/tripPreview";

type Params = { params: Promise<{ trip: string[] }> };

/** A trip someone shared (plan 163): the same page, with a preview of that trip. */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const t = await tripPreview((await params).trip);
  if (!t) return {};
  const line = tripLine(t);
  const title = `${townOnly(t.from)} to ${townOnly(t.to)}${line ? `: ${line}` : ", the good way"}`;
  const names = t.roads.map((r) => roadHeading(r).title);
  const description = `${names.length ? `${new Intl.ListFormat("en-US").format(names)}. ` : ""}Find the good backroads along your own trip, and how many minutes each one adds.`;
  const image = { url: `/api/trip-card/${t.link}`, ...OG_SIZE, type: "image/png", alt: title };
  return {
    title,
    description,
    alternates: { canonical: "/trip" },
    // One for every pair of towns: only the trip page itself belongs in search.
    robots: { index: false },
    openGraph: { title, description, url: `/trip/${t.link}`, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function SharedTripPage({ params }: Params) {
  if (!(await tripPreview((await params).trip))) redirect("/trip");
  return <TripPlanner />;
}
