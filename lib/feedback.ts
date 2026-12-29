/**
 * Feedback and bug reports (plan 162): what goes with one, in plain words.
 * components/FeedbackDialog.tsx is the form, and the site admin reads them on
 * the site stats page. The address of the page is never sent (it can hold an
 * invite, a private group, or a trip): only its kind, and the road on a road page.
 */
export type FeedbackKind = "bug" | "idea" | "other";

export const FEEDBACK_MAX = 2000;

/** The form's buttons, in order. */
export const FEEDBACK_KINDS: { kind: FeedbackKind; label: string }[] = [
  { kind: "bug", label: "A bug" },
  { kind: "idea", label: "An idea" },
  { kind: "other", label: "Something else" },
];

/** In the admin's list. */
export const FEEDBACK_LABEL: Record<FeedbackKind, string> = { bug: "Bug", idea: "Idea", other: "Feedback" };

const OPEN = "sl-feedback";

/** Open the form from anywhere in the app. */
export const openFeedback = (kind: FeedbackKind = "bug") => window.dispatchEvent(new CustomEvent(OPEN, { detail: kind }));

export function onFeedback(fn: (kind: FeedbackKind) => void) {
  const hear = (e: Event) => fn((e as CustomEvent<FeedbackKind>).detail);
  window.addEventListener(OPEN, hear);
  return () => window.removeEventListener(OPEN, hear);
}

// The first part of an address, to one word and how it reads.
const PAGES: Record<string, [string, string]> = {
  "": ["map", "the map"],
  road: ["road", "a road page"],
  g: ["group", "a group page"],
  groups: ["groups", "the groups list"],
  e: ["event", "an event page"],
  u: ["profile", "a profile"],
  people: ["people", "People"],
  messages: ["messages", "Messages"],
  notifications: ["notifications", "Notifications"],
  spots: ["spots", "Your spots"],
  me: ["me", "Edit profile"],
  settings: ["settings", "Settings"],
  about: ["about", "the About page"],
  trip: ["trip", "Good roads along the way"],
  route: ["route", "the day route"],
  sunday: ["sunday", "This Sunday's line"],
  j: ["join", "an invite page"],
  signin: ["signin", "the sign-in page"],
  "best-driving-roads": ["state", "the top roads pages"],
};
const WORDS = Object.fromEntries(Object.values(PAGES));

/** What's sent for a page: one word, and the road's id on a road page. */
export function feedbackPage(path: string): { page: string; road?: string } {
  const [first = "", second = ""] = path.split(/[?#]/)[0].split("/").filter(Boolean);
  const page = PAGES[first]?.[0] ?? "other";
  return page === "road" && /^[a-f0-9]{12}$/.test(second) ? { page, road: second } : { page };
}

/** "a road page", for the form and the admin's list. */
export const pageWords = (page: string | null) => WORDS[page ?? ""] ?? "another page";

/** "iPhone, Safari 26, installed app": enough to try the same thing, and nothing that tells two people apart. */
export function deviceWords(ua: string, touchPoints: number, installed: boolean): string {
  const system = /iPhone|iPod/.test(ua) ? "iPhone"
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1) ? "iPad"
    : /Android/.test(ua) ? (/Mobile/.test(ua) ? "Android phone" : "Android tablet")
    : /Windows/.test(ua) ? "Windows"
    : /Macintosh/.test(ua) ? "Mac"
    : /CrOS/.test(ua) ? "Chromebook"
    : /Linux/.test(ua) ? "Linux" : "Unknown device";
  // Most browsers also call themselves Chrome or Safari, so those two go last.
  const browsers: [string, RegExp][] = [
    ["Edge", /Edg(?:e|A|iOS)?\/(\d+)/], ["Opera", /OPR\/(\d+)/], ["Samsung Internet", /SamsungBrowser\/(\d+)/],
    ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/], ["Chrome", /(?:Chrome|CriOS)\/(\d+)/], ["Safari", /Version\/(\d+)[\d.]* .*Safari/],
  ];
  let browser = "";
  for (const [name, re] of browsers) {
    const v = re.exec(ua)?.[1];
    if (v) {
      browser = `${name} ${v}`;
      break;
    }
  }
  return [system, browser, installed ? "installed app" : ""].filter(Boolean).join(", ");
}
