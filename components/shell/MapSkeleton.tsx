import { memo, useEffect, useRef } from "react";
import { startWarp, warpWorker } from "@/lib/warp";

const worker = () => `(${warpWorker})()`;
/** Starts the picture as the page arrives, before the app's own code has loaded. */
const NOW = { __html: `<script>(${startWarp})(document.currentScript.parentNode,${JSON.stringify(worker()).replace(/</g, "\\u003c")})</script>` };

/** What the map shows while it loads (plans 100, 104, 109): road light flying past and turning, in the scores' colors, until the map arrives out of it. */
export default memo(function MapSkeleton() {
  const box = useRef<HTMLDivElement>(null);
  // Coming from another page the script above doesn't run, so start it here.
  useEffect(() => {
    if (box.current) startWarp(box.current, worker());
  }, []);
  return <div ref={box} className="map-skeleton" aria-hidden="true" suppressHydrationWarning dangerouslySetInnerHTML={NOW} />;
});
