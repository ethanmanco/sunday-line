import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import RoadsPanel from "@/components/RoadsPanel";
import { addedSpot } from "@/lib/addedRoadsServer";
import { fullTitle } from "@/lib/nicknames";
import { lengthText, pavementText } from "@/lib/roads";
import { findRoad, movedRoad } from "@/lib/serverData";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const r = await findRoad(id);
  if (!r) return { title: "Road not found" };
  const title = fullTitle(r);
  const description = `Overall ${r.scores.overall}, Twisty ${r.scores.twisty}, Speed ${r.scores.speed}, Pavement ${pavementText(r.scores)}. ${lengthText(r, "imperial")}, ${r.speed.text}.`;
  return {
    title,
    description,
    alternates: { canonical: `/road/${r.id}` },
    openGraph: { title, description, url: `/road/${r.id}` },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function RoadPage({ params }: Params) {
  const { id } = await params;
  const road = await findRoad(id);
  if (!road) {
    // A road a rebuild gave a new ID: send old links to it (11.81).
    const now = await movedRoad(id);
    if (now) permanentRedirect(`/road/${now}`);
    // One a member added opens by its spot (plan 134).
    const spot = await addedSpot(id);
    if (spot) redirect(`/?spot=${spot}`);
    notFound();
  }
  return <RoadsPanel initialRoadId={id} initialRoad={road} />;
}
