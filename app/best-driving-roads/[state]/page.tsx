import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SITE_URL } from "@/lib/config";
import { lengthText, scoreColor, scoreInk, speedShort } from "@/lib/roads";
import { addedInState } from "@/lib/addedRoadsServer";
import { loadStates } from "@/lib/serverData";
import { countText, stateBySlug, stateDescription, statePages, statePath, stateTitle, STATES_PATH } from "@/lib/statePages";
import styles from "../states.module.css";

// One page per state, built with the site from the published road data: the
// same for every visitor, so nothing here depends on who is looking. The roads
// members added are public too, and read again at most once an hour (plan 130).
export const dynamicParams = false;

type Params = { params: Promise<{ state: string }> };

export async function generateStaticParams() {
  return statePages(await loadStates()).map((s) => ({ state: s.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const s = stateBySlug(await loadStates(), (await params).state);
  if (!s) return { title: "State not found" };
  const title = stateTitle(s.name);
  const description = stateDescription(s);
  return {
    title,
    description,
    alternates: { canonical: statePath(s) },
    openGraph: { title, description, url: statePath(s) },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function StatePage({ params }: Params) {
  const file = await loadStates();
  const s = stateBySlug(file, (await params).state);
  if (!s) notFound();
  const added = (await addedInState(s.name)).slice(0, 25);
  const others = statePages(file).filter((o) => o.slug !== s.slug);
  // The list for search engines (schema.org ItemList), in the same order as the page.
  const ld = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: stateTitle(s.name),
    itemListOrder: "https://schema.org/ItemListOrderDescending",
    numberOfItems: s.roads.length,
    itemListElement: s.roads.map((r, i) => ({ "@type": "ListItem", position: i + 1, name: r.name, url: `${SITE_URL}/road/${r.id}` })),
  };
  return (
    <div className="page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      <p className={styles.crumb}>
        <Link href={STATES_PATH}>All states</Link>
      </p>
      <h1>{stateTitle(s.name)}</h1>
      <p className="lead">
        Sunday Line rates the roads in {s.name} by how much fun they are to drive at legal speeds: how twisty they are
        next to real race tracks, how much the speed limit holds you back, the pavement, and the scenery. These are the{" "}
        {s.roads.length} best of the {countText(s.drivers)} driver&apos;s roads it found in {s.name}, ranked by Overall
        score.
      </p>
      <p className="links">
        <Link className="button" href="/">Open the map</Link>
        <Link className="button ghost" href="/about#scoring">How roads are scored</Link>
      </p>

      <ol className={`roads ${styles.list}`} aria-label={`Top ${s.roads.length} driving roads in ${s.name}`}>
        {s.roads.map((r, i) => (
          <li key={r.id}>
            <Link className={`road ${styles.row}`} href={`/road/${r.id}`}>
              <span className="badge" aria-hidden="true" style={{ background: scoreColor(r.scores.overall), color: scoreInk(r.scores.overall) }}>
                {r.scores.overall}
              </span>
              <span className="road-main">
                <span className="road-name">
                  <span className="rank">{i + 1}.</span> {r.name}
                </span>
                {r.near && <span className="road-meta">Near {r.near}</span>}
                <span className="road-meta">
                  Overall {r.scores.overall} · Twisty {r.scores.twisty}
                </span>
                <span className="road-meta">
                  {lengthText(r, "imperial")} · {speedShort(r)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ol>

      {added.length > 0 && (
        <>
          <h2>Added by members</h2>
          <p className="fine">Driver&apos;s roads in {s.name} that Sunday Line didn&apos;t have until someone added them.</p>
          <ol className={`roads ${styles.list}`} aria-label={`Driving roads members added in ${s.name}`}>
            {added.map((r) => (
              <li key={r.id}>
                <Link className={`road ${styles.row}`} href={`/?spot=${r.id}`}>
                  <span className="badge" aria-hidden="true" style={{ background: scoreColor(r.scores.overall), color: scoreInk(r.scores.overall) }}>
                    {r.scores.overall}
                  </span>
                  <span className="road-main">
                    <span className="road-name">{r.name}</span>
                    {r.by && <span className="road-meta">Added by {r.by}</span>}
                    <span className="road-meta">
                      Overall {r.scores.overall} · Twisty {r.scores.twisty}
                    </span>
                    <span className="road-meta">
                      {[r.miles ? `${r.miles} mi` : null, r.limit].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </>
      )}

      <p className="fine">
        Tap a road for its map, directions, and what drivers say about it. A speed limit marked &quot;estimated&quot; is
        what roads like it in {s.name} are usually posted at, where no sign is recorded. Always follow the signs.
      </p>
      <p className="fine">
        Road data &copy;{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>, under
        the Open Database License. Updated {file.generated}.
      </p>

      <h2>Other states</h2>
      <ul className={styles.states}>
        {others.map((o) => (
          <li key={o.slug}>
            <Link href={statePath(o)}>{o.name}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
