import type { Metadata } from "next";
import Link from "next/link";
import { loadStates } from "@/lib/serverData";
import { countText, statePages, statePath, STATES_PATH } from "@/lib/statePages";
import styles from "./states.module.css";

const title = "Best driving and motorcycle roads by state";
const description =
  "The best driving and motorcycle roads in every state, ranked by how twisty, fast, and smooth they are at legal speeds. Pick a state for its top roads.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: STATES_PATH },
  openGraph: { title, description, url: STATES_PATH },
  twitter: { card: "summary_large_image", title, description },
};

export default async function States() {
  const file = await loadStates();
  const states = statePages(file);
  return (
    <div className="page">
      <h1>{title}</h1>
      <p className="lead">
        Sunday Line rates roads across the United States by how much fun they are to drive at legal speeds. Pick a
        state for its top driver&apos;s roads, or <Link href="/">open the map</Link> to find roads near you.
      </p>
      <ul className={styles.stateList}>
        {states.map((s) => (
          <li key={s.slug}>
            <Link className={styles.stateRow} href={statePath(s)}>
              <b>{s.name}</b>
              <span className="road-meta">
                {countText(s.drivers)} driver&apos;s roads · best: {s.roads[0].name}, Overall {s.roads[0].scores.overall}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="fine">
        Road data &copy;{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>, under
        the Open Database License. Updated {file.generated}.
      </p>
    </div>
  );
}
