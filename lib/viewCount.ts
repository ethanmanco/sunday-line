/**
 * The anonymous page view counter (11.66). Only the kind of page is counted
 * (and the road, on road pages): never ids, usernames, invite tokens, or
 * anything about the visitor.
 */

export type PageKind =
  | "map" | "road" | "group" | "groups" | "event" | "profile" | "people" | "messages"
  | "notifications" | "spots" | "about" | "me" | "join" | "signin" | "state" | "other";

export interface CountedPage {
  page: PageKind;
  road?: string;
}

const ROAD_ID = /^[a-f0-9]{12}$/;

/** What to count for a path, or null for pages that aren't counted (the admin pages). */
export function pageForPath(path: string): CountedPage | null {
  const parts = path.split("?")[0].split("/").filter(Boolean);
  const first = parts[0] ?? "";
  switch (first) {
    case "":
      return { page: "map" };
    case "road": {
      const id = parts[1] ?? "";
      return ROAD_ID.test(id) ? { page: "road", road: id } : { page: "road" };
    }
    case "g":
      return { page: "group" };
    case "groups":
      return { page: "groups" };
    case "e":
      return { page: "event" };
    case "u":
      return { page: "profile" };
    case "people":
    case "messages":
    case "notifications":
    case "spots":
    case "about":
    case "me":
      return { page: first };
    case "j":
      return { page: "join" };
    case "signin":
    case "auth":
      return { page: "signin" };
    case "best-driving-roads":
      // The state pages (16) and the city pages under them (168).
      return parts.length <= 3 ? { page: "state" } : { page: "other" };
    case "admin":
      return null;
    default:
      return { page: "other" };
  }
}

export const NO_COUNT_KEY = "sl-no-count";

/** The last day (Central time) this device visited, for new and returning visitors (13.17). */
export const SEEN_KEY = "sl-seen";

/**
 * What a visit adds to the new and returning visitor counts: a device's first
 * visit ever is new, its first visit on each later day is returning, and any
 * other visit adds nothing. Only the last day is kept, on the device.
 */
export function visitorKind(store: Pick<Storage, "getItem" | "setItem">, today: string): "visitor_new" | "visitor_return" | null {
  const last = store.getItem(SEEN_KEY);
  if (last === today) return null;
  store.setItem(SEEN_KEY, today);
  return last ? "visitor_return" : "visitor_new";
}

// Search engines, AI crawlers, link previews and automated browsers run the
// page too (plan 167): on 2026-12-26, 147 of a day's 173 visits were theirs.
const BOT = /bots?\b|crawl|spider|slurp|headless|lighthouse|googleother|google-|\(compatible;|; ?compatible;|facebookexternalhit|bingpreview|puppeteer|playwright|phantomjs/i;

/** True for a browser that says it's a crawler or is driven by a program. (Cubot is a phone brand.) */
export function isBot(nav: { userAgent: string; webdriver?: boolean }): boolean {
  return nav.webdriver === true || BOT.test(nav.userAgent.replace(/\bcubot\b/gi, ""));
}

/** How long a page has to be on screen to count without a touch, wheel or key. */
export const PERSON_MS = 10_000;
const PERSON_EVENTS = ["pointerdown", "pointermove", "touchstart", "wheel", "keydown"] as const;

let person = false;
let waiting: (() => void)[] | null = null;

/**
 * Runs `then` once someone seems to be there (plan 167): the first touch, mouse
 * move, wheel or key, or 10 seconds with the page on screen. Crawlers that pass
 * for a normal browser load the page and leave. After that it runs at once.
 */
export function whenPersonHere(then: () => void): void {
  if (person) return then();
  if (waiting) {
    waiting.push(then);
    return;
  }
  waiting = [then];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const watch = () => {
    clearTimeout(timer);
    if (document.visibilityState === "visible") timer = setTimeout(here, PERSON_MS);
  };
  // Not "scroll": the app scrolls its own lists. Not events a script made up.
  const act = (e: Event) => {
    if (e.isTrusted) here();
  };
  function here() {
    person = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", watch);
    for (const name of PERSON_EVENTS) window.removeEventListener(name, act, true);
    const run = waiting ?? [];
    waiting = null;
    for (const f of run) f();
  }
  document.addEventListener("visibilitychange", watch);
  for (const name of PERSON_EVENTS) window.addEventListener(name, act, { capture: true, passive: true });
  watch();
}

/** Bots, Global Privacy Control, Do Not Track, or "don't count this device" turn the counter off. */
export function countingAllowed(): boolean {
  try {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (isBot(nav)) return false;
    if (nav.globalPrivacyControl === true || nav.doNotTrack === "1") return false;
    return localStorage.getItem(NO_COUNT_KEY) !== "1";
  } catch {
    return false;
  }
}

// What Vercel Analytics is told about each page (11.68): the same kinds as the
// counter above. Group, drive, chat, profile and invite ids are swapped for a
// placeholder, and the query and #part are dropped (they can hold spot ids).
const ANALYTICS_PATH: Record<PageKind, string> = {
  map: "/",
  road: "/road/[id]",
  group: "/g/[id]",
  groups: "/groups",
  event: "/e/[id]",
  profile: "/u/[username]",
  people: "/people",
  messages: "/messages",
  notifications: "/notifications",
  spots: "/spots",
  about: "/about",
  me: "/me",
  join: "/j/[invite]",
  signin: "/signin",
  state: "/best-driving-roads",
  other: "/other",
};

/** The state and city pages, which are the same for everyone: Vercel Analytics gets them as they are. */
const STATE_PAGE = /^\/best-driving-roads(\/[a-z]+(-[a-z]+)*){0,2}\/?$/;

/** The address to send to Vercel Analytics, or null to send nothing. Road and state pages keep their address (they're public). */
export function analyticsUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (STATE_PAGE.test(url.pathname)) return `${url.origin}${url.pathname.replace(/\/$/, "")}`;
  const counted = pageForPath(url.pathname);
  if (!counted) return null;
  const path = counted.road ? `/road/${counted.road}` : ANALYTICS_PATH[counted.page];
  return `${url.origin}${path}`;
}

// Where a visit came from (plan 18.1): one word from a short fixed list, sent
// once at the start of a visit. Never the address it came from, a search, or
// anything about the visitor. A link can say where it was posted with
// ?ref=reddit (or utm_source=reddit), since apps often hide where a tap came from.
export const VISIT_SOURCES = [
  "google", "bing", "duckduckgo", "other_search", "ai", "reddit", "facebook", "instagram", "x", "youtube",
  "other_site", "direct",
] as const;
export type VisitSource = (typeof VISIT_SOURCES)[number];

const HOSTS: [RegExp, VisitSource][] = [
  [/^(chatgpt\.com|chat\.openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com)$/, "ai"],
  [/(^|\.)google\.[a-z.]+$|^com\.google\.android\.googlequicksearchbox$/, "google"],
  [/(^|\.)bing\.com$/, "bing"],
  [/(^|\.)duckduckgo\.com$/, "duckduckgo"],
  [/(^|\.)(yahoo\.[a-z.]+|ecosia\.org|search\.brave\.com|yandex\.[a-z.]+|baidu\.com|startpage\.com)$/, "other_search"],
  [/(^|\.)(reddit\.com|redd\.it)$/, "reddit"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, "facebook"],
  [/(^|\.)instagram\.com$/, "instagram"],
  [/^(t\.co|(.+\.)?twitter\.com|(.+\.)?x\.com)$/, "x"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
];

const TAGS: Record<string, VisitSource> = {
  google: "google", bing: "bing", duckduckgo: "duckduckgo", ddg: "duckduckgo",
  chatgpt: "ai", openai: "ai", perplexity: "ai", claude: "ai", gemini: "ai", ai: "ai",
  reddit: "reddit", facebook: "facebook", fb: "facebook", instagram: "instagram", ig: "instagram",
  x: "x", twitter: "x", youtube: "youtube", yt: "youtube",
};

function hostOf(raw: string): string | null {
  try {
    const u = new URL(raw);
    // An app on Android can send android-app://com.google.android.googlequicksearchbox/.
    return (u.hostname || u.host || "").toLowerCase().replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** Where a visit came from: a ?ref= or utm_source= tag first, then the page that linked here. */
export function visitSource(referrer: string, pageUrl: string): VisitSource {
  const here = hostOf(pageUrl);
  try {
    const params = new URL(pageUrl).searchParams;
    const tag = (params.get("ref") ?? params.get("utm_source") ?? "").trim().toLowerCase();
    if (tag) return TAGS[tag] ?? "other_site";
  } catch {
    // Not a full address: go by the referrer only.
  }
  const host = referrer ? hostOf(referrer) : null;
  if (!host || host === here) return "direct";
  for (const [re, source] of HOSTS) if (re.test(host)) return source;
  return "other_site";
}
