import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";
import { driftAngle, pointAlong, runningLength } from "./eggs";

type LL = [number, number];
const SRC = "egg-drive";

/** A little car seen from above, nose up (north), so its rotation is the road's bearing. */
function carElement(): HTMLElement {
  const el = document.createElement("div");
  el.className = "egg-car";
  el.setAttribute("aria-hidden", "true");
  // Tire smoke behind the rear wheels, shown while it drifts (plan 65).
  el.innerHTML = `<span class="egg-smoke"></span><svg viewBox="0 0 20 34" width="20" height="34"><rect x="2" y="2" width="16" height="30" rx="6" fill="#e0567a" stroke="#fff" stroke-width="2"/><rect x="5" y="8" width="10" height="6" rx="2" fill="#cfe8ff"/><rect x="5" y="22" width="10" height="5" rx="2" fill="#cfe8ff" opacity=".8"/></svg>`;
  return el;
}

/**
 * Easter egg 1 (plan 28): fit the road in view, then drive a little car along
 * it, drawing a trail behind it (`below`: room to leave under it, for a sheet). Calls `done` with nothing changed on the map
 * afterward: the car and trail fade a moment later. Returns a stop function.
 */
export function sundayDrive(map: MLMap, ml: typeof import("maplibre-gl"), coords: LL[], done: () => void, below = 140): () => void {
  if (coords.length < 2) return () => {};
  let frame = 0;
  let stopped = false;
  const run = runningLength(coords);
  const total = run[run.length - 1];
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // About 2.5 s a mile, between 4 and 9 seconds.
  const ms = still ? 0 : Math.max(4000, Math.min(9000, (total / 1609) * 2500));

  const car = new ml.Marker({ element: carElement(), rotationAlignment: "map", pitchAlignment: "map" }).setLngLat(coords[0]);
  const trail = (pts: LL[]) => (map.getSource(SRC) as GeoJSONSource | undefined)?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pts } });
  const clean = () => {
    stopped = true;
    cancelAnimationFrame(frame);
    car.remove();
    if (map.getLayer(SRC)) map.removeLayer(SRC);
    if (map.getSource(SRC)) map.removeSource(SRC);
  };
  if (map.getLayer(SRC)) map.removeLayer(SRC);
  if (map.getSource(SRC)) map.removeSource(SRC);
  map.addSource(SRC, { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [] } } });
  map.addLayer({ id: SRC, type: "line", source: SRC, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#f5a524", "line-width": 6, "line-opacity": 0.95 } });

  const lngs = coords.map((c) => c[0]);
  const lats = coords.map((c) => c[1]);
  map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: { top: 140, bottom: below, left: 50, right: 70 }, duration: still ? 0 : 900, maxZoom: 14 });

  const finish = () => {
    if (stopped) return;
    trail(coords);
    car.setLngLat(coords[coords.length - 1]);
    done();
    window.setTimeout(clean, 2400);
  };
  // After the map settles on the road (or soon anyway, if it was already there).
  let started = false;
  const start = () => {
    if (stopped || started) return;
    started = true;
    car.addTo(map);
    if (still) return finish();
    const t0 = performance.now();
    const smoke = car.getElement().querySelector<HTMLElement>(".egg-smoke");
    let drift = 0;
    let then = t0;
    const step = (now: number) => {
      if (stopped) return;
      const d = ((now - t0) / ms) * total;
      const p = pointAlong(coords, run, d);
      // Ease into and out of each slide (about 0.15 s), so the tail swings rather than snaps.
      drift += (driftAngle(coords, run, d) - drift) * (1 - Math.exp(-(now - then) / 150));
      then = now;
      car.setLngLat(p.at).setRotation(p.bearing + drift);
      if (smoke) smoke.style.opacity = String(Math.min(1, Math.max(0, (Math.abs(drift) - 6) / 24)));
      trail([...coords.slice(0, p.passed), p.at]);
      if (d >= total) return finish();
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };
  map.once("moveend", start);
  window.setTimeout(start, 1500);
  return clean;
}
