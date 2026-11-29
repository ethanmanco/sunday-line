"use client";

import Link from "next/link";
import { useMapShell } from "@/lib/mapShell";
import { areaFor } from "@/lib/sundayLine";

/** Zoomed out past this many degrees, "here" isn't a place to drive. */
const CLOSE_DEG = 4;

/**
 * The way to the week's line (12.0): a button on the home map, and a card at
 * the top of the road list. Plain links on purpose: picking the line takes one
 * to nine squares of road data, which only the line's own page should download.
 */
export default function SundayLink({ as }: { as: "chip" | "card" }) {
  const shell = useMapShell();
  const b = shell?.bounds;
  if (!shell || !b || b[2] - b[0] > CLOSE_DEG || b[3] - b[1] > CLOSE_DEG * 2) return null;
  const href = `/sunday?area=${areaFor(shell.origin)}`;
  if (as === "card") {
    return (
      <Link href={href} prefetch={false} className="sunday-card">
        <b>This Sunday&apos;s line</b>
        <span className="fine">A few good roads close together, new every week</span>
      </Link>
    );
  }
  return <Link href={href} prefetch={false} className="map-chip sunday-chip">Sunday&apos;s line</Link>;
}
