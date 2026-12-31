"use client";

import { useRef } from "react";
import { useUnderTop } from "../useUnderTop";

/** On the map when some of its roads didn't load (plan 182): before, it showed a handful as if that were all of them. */
export default function RoadsOut({ onRetry }: { onRetry: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const top = useUnderTop(card, true);
  return (
    <div ref={card} className="roads-out" role="status" style={top === null ? undefined : { top }}>
      <p><b>Some roads didn&apos;t load</b><span>Check your connection and try again.</span></p>
      <button type="button" className="button small" onClick={onRetry}>Try again</button>
    </div>
  );
}
