import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SITE_URL } from "@/lib/config";
import { awayText, citiesNearby, cityBySlug, cityDescription, cityIntro, cityPages, cityPath, cityTitle, type NearRoad } from "@/lib/cityPages";
import { loadCities, loadStates } from "@/lib/serverData";
import { mapLink } from "@/lib/startAt";
import { stateBySlug, statePath, stateSlug, STATES_PATH } from "@/lib/statePages";
import CityMap from "../../CityMap";
import RoadRows from "../../RoadRows";
import styles from "../../states.module.css";

// One page per city in pipeline/tables/cities.json (plan 168), built with the
// site from the published road data: the same for every visitor.
export const dynamicParams = false;

type Params = { params: Promise<{ state: string; city: string }> };

export async function generateStaticParams() {
  return cityPages(await loadCities()).map((c) => ({ state: stateSlug(c.state), city: c.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { state, city } = await params;
  const c = cityBySlug(await loadCities(), state, city);
  if (!c) return { title: "City not found" };
  const title = cityTitle(c);
  const description = cityDescription(c);
  return {
    title,
    description,
    alternates: { canonical: cityPath(c) },
    openGraph: { title, description, url: cityPath(c) },
    twitter: { card: "summary_large_image", title, description },
  };
}

const row = (r: NearRoad) => ({ road: r.road, title: r.title, where: [cap(awayText(r)), r.road.near && `near ${r.road.near}`].filter(Boolean).join(", ") });
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export default async function CityPage({ params }: Params) {
  const { state, city } = await params;
  const file = await loadCities();
  const c = cityBySlug(file, state, city);
  if (!c) notFound();
  const st = stateBySlug(await loadStates(), state);
  const nearby = citiesNearby(file, c);
  const [lead, ...more] = cityIntro(c);
  // For search engines (schema.org): the list in the page's order, and where the page sits.
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: cityTitle(c),
      itemListOrder: "https://schema.org/ItemListOrderDescending",
      numberOfItems: c.roads.length,
      itemListElement: c.roads.map((r, i) => ({ "@type": "ListItem", position: i + 1, name: r.title, url: `${SITE_URL}/road/${r.road.id}` })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { name: "All states", url: STATES_PATH },
        ...(st ? [{ name: st.name, url: statePath(st) }] : []),
        { name: c.name, url: cityPath(c) },
      ].map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.name, item: `${SITE_URL}${x.url}` })),
    },
  ];
  return (
    <div className="page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      <p className={styles.crumb}>
        {st ? <Link href={statePath(st)}>Best roads in {st.name}</Link> : <Link href={STATES_PATH}>All states</Link>}
      </p>
      <h1>{cityTitle(c)}</h1>
      <p className="lead">{lead}</p>
      <p>{more.join(" ")}</p>
      <p className="links">
        {/* A plain link: the place is after the #, which the map reads as it opens. */}
        <a className="button" href={mapLink(c)}>Open the map near {c.name}</a>
        <Link className="button ghost" href="/about#scoring">How roads are scored</Link>
      </p>

      <CityMap city={c} />

      <RoadRows label={`Top ${c.roads.length} driving roads near ${c.name}`} rows={c.roads.map(row)} />

      {c.known.length > 0 && (
        <>
          <h2>Roads people know near {c.name}</h2>
          <p className="fine">These go by a name of their own but didn&apos;t make the list above.</p>
          <RoadRows label={`Well-known roads near ${c.name}`} rows={c.known.map(row)} ranked={false} />
        </>
      )}

      <p className="fine">
        Miles are in a straight line from {c.name} to the nearest part of the road, so the drive there is longer. A speed
        limit marked &quot;estimated&quot; is what roads like it are usually posted at, where no sign is recorded. Always
        follow the signs.
      </p>
      <p className="fine">
        Road data &copy;{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>, under
        the Open Database License. Updated {file.generated}.
      </p>

      {nearby.length > 0 && (
        <>
          <h2>Other cities nearby</h2>
          <ul className={styles.states}>
            {nearby.map((o) => (
              <li key={cityPath(o)}>
                <Link href={cityPath(o)}>{o.label}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
