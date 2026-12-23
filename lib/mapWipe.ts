import type { Map as MLMap } from "maplibre-gl";

/** How long the old picture may stay while the new roads load. */
const WAIT_MS = 1200;
/** Its fade in globals.css, and a little. */
const GONE_MS = 460;

/**
 * Switching between Driver's, Scenic, Gravel and Bounties (plan 100). The roads
 * used to vanish, then the new ones came when they were ready: a blank beat,
 * longest on a desktop, which has the most roads in view. Now a picture of the
 * map as it was lies over it until the new roads are drawn underneath, then it
 * fades, so one set turns into the other. Call it before the roads change.
 */
export function wipe(map: MLMap, sources: string[]): void {
  const canvas = map.getCanvas();
  const parent = canvas.parentElement;
  if (!parent) return;
  // A second switch during the first: what's on screen now is the first one's
  // picture or halfway from it, so let that one go on over the new roads.
  if (parent.querySelector(".map-wipe:not([data-going])")) return;
  const still = document.createElement("canvas");
  still.width = canvas.width;
  still.height = canvas.height;
  still.className = "map-wipe";
  const g = still.getContext("2d");
  if (!g) return;
  // Drawn and copied in one go: the map's own picture is thrown away after each frame.
  map.redraw();
  g.drawImage(canvas, 0, 0);
  canvas.after(still);
  let frames = 0;
  let gone = false;
  const go = () => {
    if (gone) return;
    gone = true;
    window.clearTimeout(late);
    map.off("render", look);
    map.off("movestart", go);
    still.setAttribute("data-going", "");
    window.setTimeout(() => still.remove(), GONE_MS);
  };
  // The new roads are in, and drawing them the first time takes a moment: fade
  // once two frames in a row come on time, so the fade itself never stutters.
  const settle = () => {
    map.off("render", look);
    let last = performance.now();
    let calm = 0;
    const step = () => {
      if (gone) return;
      const now = performance.now();
      calm = now - last < 30 ? calm + 1 : 0;
      last = now;
      if (calm >= 2) go();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  // Two frames first: the change itself waits for the next one (plan 96).
  const look = () => {
    if (++frames > 2 && sources.every((s) => !map.getSource(s) || map.isSourceLoaded(s)) && map.areTilesLoaded()) settle();
    else if (frames <= 2) map.triggerRepaint();
  };
  const late = window.setTimeout(go, WAIT_MS);
  map.on("render", look);
  // The map moves under a still picture: get it out of the way.
  map.on("movestart", go);
  map.triggerRepaint();
}
