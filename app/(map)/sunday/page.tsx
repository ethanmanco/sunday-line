import type { Metadata } from "next";
import SundayLine from "@/components/SundayLine";

export const metadata: Metadata = {
  title: "This Sunday's line",
  description: "This week's drive near you: a few of the best driver's roads close together, and who's in.",
};

export default function SundayPage() {
  return <SundayLine />;
}
