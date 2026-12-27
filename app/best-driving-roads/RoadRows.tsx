import Link from "next/link";
import { lengthText, scoreColor, scoreInk, speedShort } from "@/lib/roads";
import type { Road } from "@/lib/types";
import styles from "./states.module.css";

export interface RoadRow {
  road: Pick<Road, "id" | "name" | "length_m" | "speed" | "scores">;
  /** Shown instead of the road's own name. */
  title?: string;
  /** Where it is: "Near Browns", or how far from the city. */
  where?: string | null;
}

/** The road list on the state and city pages, looking like the app's own. */
export default function RoadRows({ label, rows, ranked = true }: { label: string; rows: RoadRow[]; ranked?: boolean }) {
  const List = ranked ? "ol" : "ul";
  return (
    <List className={`roads ${styles.list}`} aria-label={label}>
      {rows.map(({ road: r, title, where }, i) => (
        <li key={r.id}>
          <Link className={`road ${styles.row}`} href={`/road/${r.id}`}>
            <span className="badge" aria-hidden="true" style={{ background: scoreColor(r.scores.overall), color: scoreInk(r.scores.overall) }}>
              {r.scores.overall}
            </span>
            <span className="road-main">
              <span className="road-name">
                {ranked && <span className="rank">{i + 1}.</span>} {title ?? r.name}
              </span>
              {where && <span className="road-meta">{where}</span>}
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
    </List>
  );
}
