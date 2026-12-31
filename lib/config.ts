export const SITE_NAME = "Sunday Line";
export const GITHUB_URL = "https://github.com/ethanmanco/sunday-line";
/** The two-minute film on the About page. It has a repo of its own, since it is too big for this one and the road data needs its room (plan 181). */
const FILM = "https://ethanmanco.github.io/sunday-line-films";
/** Small enough for a phone on mobile data. */
export const FILM_URL = `${FILM}/sunday-line.mp4`;
/** Upright, for a phone held upright (plan 98). */
export const FILM_TALL_URL = `${FILM}/sunday-line-tall.mp4`;
/** 1440p in AV1, for a big screen. Not every browser plays AV1, so the page tries the 1080p H.264 one next. */
export const FILM_WIDE_URL = `${FILM}/sunday-line-1440.mp4`;
export const FILM_HD_URL = `${FILM}/sunday-line-1080.mp4`;
export const MORE_PROJECTS_URL = "https://mancolabs.dev/lab/";
export const CONTACT_EMAIL = "ethanmanco@gmail.com";

/** Absolute site address, for share links and preview images. Left blank (as in .env.example), it falls back. */
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3210");

/** Good roads along the way (plan 121): on once the site has a routing key (next.config.ts). */
export const TRIPS_ON = process.env.NEXT_PUBLIC_TRIPS === "1";

/** Google sign-in (13.0). Public by design. Empty hides the Google button. */
export const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() || "611368042323-btt3jiav22qtto3v3usrr7fel1cf8llq.apps.googleusercontent.com";

/** Web push public key (11.43). Public by design; its private half is a Supabase function secret. */
export const VAPID_PUBLIC_KEY = "BC_HinlujUDeNpQ9XO2ZeyJWbdoeytxKCs8qxJxFsAtAaCnlbjQyv1RLDjhcCsQLxCPpFswVuaOTJmVfqpIcSzQ";
