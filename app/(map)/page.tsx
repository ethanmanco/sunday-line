import type { Metadata } from "next";
import RoadsPanel from "@/components/RoadsPanel";

// The one address search engines should list for the home page (11.67).
export const metadata: Metadata = { alternates: { canonical: "/" } };

export default function Home() {
  return (
    <>
      {/* For search engines and screen readers: on screen the logo and the map say it. */}
      <h1 className="visually-hidden">Great roads to drive and ride in the United States</h1>
      <RoadsPanel />
    </>
  );
}
