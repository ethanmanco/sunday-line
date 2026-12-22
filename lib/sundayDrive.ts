import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";
import { FPS, planDrive } from "./driftCar";

type LL = [number, number];
const SRC = "egg-drive";
const SKID = "egg-skid";
/** A puff of smoke from the rear tires this often while they slide, in ms. */
const PUFF = 26;

/** A little car seen from above, nose up (north), so its rotation is the way it faces. */
function carElement(): HTMLElement {
  const el = document.createElement("div");
  el.className = "egg-car";
  el.setAttribute("aria-hidden", "true");
  const wheel = (x: number, y: number, front: boolean) =>
    `<rect${front ? ' class="egg-wheel"' : ""} x="${x}" y="${y}" width="4" height="8" rx="1.5" fill="#16181c" stroke="#fff" stroke-width=".8"/>`;
  el.innerHTML =
    `<svg viewBox="0 0 24 38" width="24" height="38">${wheel(1, 5, true)}${wheel(19, 5, true)}${wheel(1, 25, false)}${wheel(19, 25, false)}` +
    `<path d="M7 2h10q4 2 4 8v20q0 6-4 6H7q-4 0-4-6V10q0-6 4-8z" fill="#e0567a" stroke="#fff" stroke-width="1.6"/>` +
    `<path d="M6 13q6-3 12 0l-1.2 5H7.2z" fill="#cfe8ff"/><path d="M7.4 27h9.2l1 4H6.4z" fill="#cfe8ff" opacity=".8"/>` +
    `<path d="M6 4.6l3-.8M18 4.6l-3-.8" stroke="#fff6c9" stroke-width="1.8" stroke-linecap="round"/></svg>`;
  return el;
}

/**
 * Easter egg 1 (plan 28): fit the road in view, then drive a little car along
 * it, sliding through the corners (plan 70, lib/driftCar.ts), with a trail,
 * tire marks and smoke behind it (`below`: room to leave under it, for a
 * sheet). Calls `done` at the end of the road; everything it drew fades a
 * moment later. Returns a stop function.
 */
export function sundayDrive(map: MLMap, ml: typeof import("maplibre-gl"), coords: LL[], done: () => void, below = 140): () => void {
  if (coords.length < 2) return () => {};
  let frame = 0;
  let stopped = false;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const puffs = new Set<import("maplibre-gl").Marker>();

  // Placed between pixels too, or it shakes as it goes.
  const car = new ml.Marker({ element: carElement(), rotationAlignment: "map", pitchAlignment: "map", subpixelPositioning: true }).setLngLat(coords[0]);
  const draw = (id: string, lines: LL[][]) => (map.getSource(id) as GeoJSONSource | undefined)?.setData({ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: lines } });
  const removeLines = () => {
    for (const id of [SKID, SRC]) {
      if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(id)) map.removeSource(id);
    }
  };
  const clean = () => {
    stopped = true;
    cancelAnimationFrame(frame);
    car.remove();
    for (const p of puffs) p.remove();
    puffs.clear();
    removeLines();
  };
  removeLines();
  const add = (id: string, paint: Record<string, unknown>) => {
    map.addSource(id, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({ id, type: "line", source: id, layout: { "line-cap": "round", "line-join": "round" }, paint: { ...paint, "line-opacity-transition": { duration: 500, delay: 0 } } });
  };
  add(SRC, { "line-color": "#f5a524", "line-width": 6, "line-opacity": 0.95 });
  add(SKID, { "line-color": "#16181c", "line-width": 3, "line-opacity": 0.75 });

  const lngs = coords.map((c) => c[0]);
  const lats = coords.map((c) => c[1]);
  map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: { top: 140, bottom: below, left: 50, right: 70 }, duration: still ? 0 : 900, maxZoom: 14 });

  const finish = () => {
    if (stopped) return;
    done();
    window.setTimeout(() => {
      if (stopped) return;
      car.getElement().classList.add("gone");
      for (const id of [SRC, SKID]) if (map.getLayer(id)) map.setPaintProperty(id, "line-opacity", 0);
      window.setTimeout(clean, 600);
    }, 2000);
  };
  const puff = (at: LL, size: number) => {
    const el = document.createElement("div");
    el.className = "egg-puff";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = `<i style="--s:${size.toFixed(2)}"></i>`;
    const m = new ml.Marker({ element: el, subpixelPositioning: true }).setLngLat(at).addTo(map);
    puffs.add(m);
    window.setTimeout(() => {
      m.remove();
      puffs.delete(m);
    }, 900);
  };
  // After the map settles on the road (or soon anyway, if it was already there).
  let started = false;
  const start = () => {
    if (stopped || started) return;
    started = true;
    const { frames, line } = planDrive(coords, map.getZoom());
    const end = frames.length - 1;
    if (still) {
      car.setLngLat(coords[coords.length - 1]).addTo(map);
      draw(SRC, [line]);
      return finish();
    }
    car.setRotation(frames[0].facing).addTo(map);
    const wheels = car.getElement().querySelectorAll<SVGElement>(".egg-wheel");
    // One pair of tire marks for each slide.
    const marks: LL[][] = [];
    let marking = false;
    let marked = 0;
    let puffed = 0;
    let tire = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      if (stopped) return;
      const t = Math.min(end, Math.max(0, ((now - t0) / 1000) * FPS));
      const i = Math.floor(t);
      const a = frames[i];
      const b = frames[Math.min(end, i + 1)];
      const f = t - i;
      const at: LL = [a.at[0] + (b.at[0] - a.at[0]) * f, a.at[1] + (b.at[1] - a.at[1]) * f];
      car.setLngLat(at).setRotation(a.facing + (b.facing - a.facing) * f);
      // The front wheels point down the road while the car points into the corner.
      const steer = Math.max(-38, Math.min(38, -a.drift));
      for (const w of wheels) w.style.transform = `rotate(${steer.toFixed(1)}deg)`;
      for (; marked <= i; marked++) {
        const fr = frames[marked];
        const on = fr.slide > 0.12;
        if (on && !marking) marks.push([], []);
        if (on) {
          marks[marks.length - 2].push(fr.tires[0]);
          marks[marks.length - 1].push(fr.tires[1]);
        }
        marking = on;
      }
      if (a.slide > 0.12 && now - puffed > PUFF) {
        puffed = now;
        tire = 1 - tire;
        puff(a.tires[tire], 0.55 + a.slide * 0.6);
      }
      draw(SRC, [[...line.slice(0, Math.floor(a.done * (line.length - 1)) + 1), at]]);
      draw(SKID, marks.filter((m) => m.length > 1));
      if (t >= end) return finish();
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };
  map.once("moveend", start);
  window.setTimeout(start, 1500);
  return clean;
}
