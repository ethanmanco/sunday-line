import type { SkyKind } from "./sky";

/** Pictures of what's in the sky (plan 139), 48 across. As text: the loading screen draws one before the app's code is in. */
const spots = (fill: string) => `<g fill="${fill}"><circle cx="18" cy="19" r="4.2"/><circle cx="30" cy="17" r="2.6"/><circle cx="28" cy="30" r="5"/><circle cx="17" cy="31" r="2.6"/><circle cx="35.5" cy="25" r="1.8"/></g>`;
const moon = (fill: string, dark: string, r = 17) => `<circle cx="24" cy="24" r="${r}" fill="${fill}" stroke="#5b4a1e" stroke-opacity=".55" stroke-width="1.2"/>${spots(dark)}`;
const rays = Array.from({ length: 12 }, (_, i) => {
  const a = (i * Math.PI) / 6, to = i % 2 ? 19 : 22.5;
  const at = (r: number) => `${(24 + r * Math.cos(a)).toFixed(1)} ${(24 + r * Math.sin(a)).toFixed(1)}`;
  return `M${at(15.5)}L${at(to)}`;
}).join("");
const streak = (x: number, y: number, r: number, long: number) => {
  const w = r * 0.7;
  return `<path fill-opacity=".6" d="M${x - w} ${y - w}L${x + w} ${y + w}L${x + long} ${y - long}Z"/><circle cx="${x}" cy="${y}" r="${r}"/>`;
};

export const SKY_ART: Record<SkyKind, string> = {
  "solar-total": `<path d="${rays}" stroke="#fbc94c" stroke-width="2.4" stroke-linecap="round"/><circle cx="24" cy="24" r="11.5" fill="#14161c" stroke="#ffe7a8" stroke-width="2.4"/>`,
  "solar-ring": `<circle cx="24" cy="24" r="15" fill="#14161c" stroke="#fbb43c" stroke-width="5"/>`,
  solar: `<path fill="#fbb43c" d="M39.96 22.82A16 16 0 1 1 25.18 8.04A11 11 0 0 0 39.96 22.82Z"/>`,
  "lunar-total": `${moon("#cf6242", "#a8452e")}<path fill="#4d1713" fill-opacity=".42" d="M24 7a17 17 0 0 1 0 34a24 24 0 0 0 0-34z"/>`,
  lunar: `${moon("#f2e3b6", "#cdb67f")}<path fill="#7a2f24" fill-opacity=".9" d="M32.5 9.3A17 17 0 0 0 9.3 32.5A24 24 0 0 0 32.5 9.3Z"/>`,
  aurora: `<g fill="none" stroke-width="6" stroke-linecap="round"><path stroke="#5fe3a1" d="M10 38C14 28 8 22 12 9"/><path stroke="#35c4c0" d="M22 41C27 29 20 21 25 6"/><path stroke="#9a7bf0" d="M34 38C39 29 32 22 37 10"/></g>`,
  meteor: `<g fill="currentColor">${streak(15, 33, 3.4, 26)}${streak(8, 19, 2.2, 14)}${streak(29, 41, 2.2, 14)}</g>`,
  supermoon: moon("#f6e8bd", "#d2bb84", 20.5),
  harvest: moon("#f2b25a", "#d38f3c", 18.5),
  moon: moon("#f2e3b6", "#cdb67f"),
};

/** A good day for a drive (plan 141). Not in SKY_ART: the loading screen can't know the weather. */
export const NICE_ART = `<path d="${rays}" stroke="#fbb43c" stroke-width="2.8" stroke-linecap="round"/><circle cx="24" cy="24" r="10.5" fill="#fbb43c"/>`;

/** Where the app leaves the rarest thing it found for where you were looking: "2027-01-03|meteor". No place in it. */
export const SKY_KEY = "sl-sky";

/**
 * Puts tonight's picture in the middle of the loading screen. Sent to the page
 * as text, like startWarp (lib/warp.ts), so it stands alone. `nights`: the
 * country's own list by date, for when the app hasn't left one tonight.
 */
export function showSky(box: HTMLElement, nights: Record<string, string>, art: Record<string, string>) {
  if (box.querySelector(".sky-now")) return;
  try {
    const test = new URLSearchParams(location.search).get("sky");
    const d = test ? new Date(test) : new Date();
    // Mornings belong to the night before, until it's light.
    if (d.getHours() > 6 && d.getHours() < 12) return;
    d.setHours(d.getHours() - 12);
    const night = `${d.getFullYear()}-${`0${d.getMonth() + 1}`.slice(-2)}-${`0${d.getDate()}`.slice(-2)}`;
    const left = test ? null : (localStorage.getItem("sl-sky") || "").split("|");
    const kind = left && left[0] === night ? left[1] : nights[night];
    if (!kind || !art[kind]) return;
    const el = document.createElement("div");
    el.className = "sky-now";
    el.innerHTML = `<svg viewBox="0 0 48 48" fill="none">${art[kind]}</svg>`;
    box.appendChild(el);
  } catch {
    // Just the road light, then.
  }
}
