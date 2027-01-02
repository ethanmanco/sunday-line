import type { Metadata } from "next";
import TripPlanner from "@/components/TripPlanner";
import { TRIPS_ON } from "@/lib/config";

export const metadata: Metadata = {
  title: "Good roads along the way",
  description: "Going somewhere? Find the driving roads worth a detour, and how many minutes each one adds. Or just get a loop of them back home.",
  alternates: { canonical: "/trip" },
  // Nothing to find here until it has a routing key.
  ...(TRIPS_ON ? {} : { robots: { index: false } }),
};

export default function TripPage() {
  return <TripPlanner />;
}
