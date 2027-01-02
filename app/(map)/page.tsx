import type { Metadata } from "next";
import RoadsPanel from "@/components/RoadsPanel";
import { SITE_NAME, SITE_URL } from "@/lib/config";

// The one address search engines should list for the home page (11.67).
export const metadata: Metadata = { alternates: { canonical: "/" } };

// The name search results show for the site (schema.org).
const site = JSON.stringify({ "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, url: `${SITE_URL}/` });

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: site }} />
      {/* For search engines and screen readers: on screen the logo and the map say it. */}
      <h1 className="visually-hidden">Great roads to drive and ride in the United States</h1>
      <RoadsPanel />
    </>
  );
}
