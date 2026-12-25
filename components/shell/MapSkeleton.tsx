import { memo, useEffect, useRef, useState } from "react";
import { HAT_ART, showSky, SKY_ART } from "@/lib/skyIcons";
import { startWarp, warpWorker } from "@/lib/warp";

const ART = { ...SKY_ART, hat: HAT_ART };
const worker = () => `(${warpWorker})()`;
/** Starts the picture as the page arrives, before the app's own code has loaded. */
const text = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
const now = (nights: Record<string, string>) => ({ __html: `<script>(${startWarp})(document.currentScript.parentNode,${text(worker())});(${showSky})(document.currentScript.parentNode,${text(nights)},${text(ART)})</script>` });

/** What the map shows while it loads (plans 100, 104, 109): road light flying past and turning, in the scores' colors, until the map arrives out of it. In the middle, the rarest thing in the sky tonight, if there is one (plan 139). */
export default memo(function MapSkeleton({ nights }: { nights: Record<string, string> }) {
  const box = useRef<HTMLDivElement>(null);
  // Coming from another page the script above doesn't run, so start it here.
  useEffect(() => {
    if (!box.current) return;
    startWarp(box.current, worker());
    showSky(box.current, nights, ART);
  }, [nights]);
  const [html] = useState(() => now(nights));
  return <div ref={box} className="map-skeleton" aria-hidden="true" suppressHydrationWarning dangerouslySetInnerHTML={html} />;
});
