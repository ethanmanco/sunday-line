/**
 * What a visitor tapped before signing in (15.1): Save, Join, Follow, "I'm in",
 * one of the + choices, or a "How far would you drive for it?" answer. It's kept
 * on this device only, and the page it came from does it once they're signed in
 * and have a profile, so they don't have to find it and tap again.
 *
 * Nothing about where anyone is goes in here: only which road, group, person or
 * Sunday area the button was for. A tap older than FRESH_MS is dropped, and so
 * is anything that doesn't look like one of ours.
 */
import { rememberReturn, USERNAME_PATTERN, type Worth } from "./supabase";

export type PendingAction =
  | { kind: "save"; road: string; name: string }
  | { kind: "join"; group: string; name: string }
  | { kind: "follow"; username: string }
  | { kind: "sunday"; area: string }
  | { kind: "add"; what: "road" | "point" | "headsup" }
  | { kind: "worth"; road: string; name: string; worth: Worth };

const KEY = "sl-pending";
/** Long enough for an email code and a new profile, short enough to forget a tap they gave up on. */
export const FRESH_MS = 30 * 60_000;

const ROAD = /^[a-f0-9]{12}$/;
const GROUP = /^[A-Za-z0-9_-]{3,40}$/;
const AREA = /^-?\d{1,2}_-?\d{1,3}$/;
const ADDS = ["road", "point", "headsup"];

const name = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= 80;

/** A stored tap, or null if it's stale or not one of ours. */
export function parseAction(raw: string | null, now: number): PendingAction | null {
  if (!raw) return null;
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object" || typeof v.at !== "number" || now - v.at > FRESH_MS || v.at > now + 60_000) return null;
  const a = v.action as Record<string, unknown> | undefined;
  if (!a || typeof a !== "object") return null;
  switch (a.kind) {
    case "save":
      return typeof a.road === "string" && ROAD.test(a.road) && name(a.name) ? { kind: "save", road: a.road, name: a.name } : null;
    case "join":
      return typeof a.group === "string" && GROUP.test(a.group) && name(a.name) ? { kind: "join", group: a.group, name: a.name } : null;
    case "follow":
      return typeof a.username === "string" && USERNAME_PATTERN.test(a.username) ? { kind: "follow", username: a.username } : null;
    case "sunday":
      return typeof a.area === "string" && AREA.test(a.area) ? { kind: "sunday", area: a.area } : null;
    case "add":
      return typeof a.what === "string" && ADDS.includes(a.what) ? { kind: "add", what: a.what as "road" | "point" | "headsup" } : null;
    case "worth":
      return typeof a.road === "string" && ROAD.test(a.road) && name(a.name) && [1, 2, 3, 4].includes(a.worth as number)
        ? { kind: "worth", road: a.road, name: a.name, worth: a.worth as Worth }
        : null;
    default:
      return null;
  }
}

export function serializeAction(action: PendingAction, now: number): string {
  return JSON.stringify({ at: now, action });
}

/** Remember the tap and the page to come back to. */
export function rememberAction(action: PendingAction, returnTo: string) {
  rememberReturn(returnTo);
  try {
    localStorage.setItem(KEY, serializeAction(action, Date.now()));
  } catch {
    // Storage blocked: signing in still works, they just tap again.
  }
}

/** The waiting tap, left in place (the sign-in page shows what it's for). */
export function peekAction(): PendingAction | null {
  try {
    const a = parseAction(localStorage.getItem(KEY), Date.now());
    if (!a) localStorage.removeItem(KEY);
    return a;
  } catch {
    return null;
  }
}

/** The waiting tap if it's this page's, cleared so it only happens once. */
export function takeAction<K extends PendingAction["kind"]>(
  kind: K,
  matches: (a: Extract<PendingAction, { kind: K }>) => boolean = () => true,
): Extract<PendingAction, { kind: K }> | null {
  const a = peekAction();
  if (!a || a.kind !== kind || !matches(a as Extract<PendingAction, { kind: K }>)) return null;
  forgetAction();
  return a as Extract<PendingAction, { kind: K }>;
}

/** Drop the waiting tap (after doing it, or when signing in from the menu starts fresh). */
export function forgetAction() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to forget.
  }
}

/** The sign-in page's headline for the waiting tap. */
export function actionHeadline(a: PendingAction | null): string {
  if (!a) return "Sign in";
  switch (a.kind) {
    case "save": return `Sign in to save ${a.name}`;
    case "join": return `Sign in to join ${a.name}`;
    case "follow": return `Sign in to follow @${a.username}`;
    case "sunday": return "Sign in to say you're in";
    case "add": return a.what === "road" ? "Sign in to add a road" : a.what === "point" ? "Sign in to add a place" : "Sign in to post a heads-up";
    case "worth": return `Sign in to save your answer for ${a.name}`;
  }
}

/** Plain "Sign in" (the menu, the top bar): no waiting tap, and come back to this page. */
export function signInFromHere() {
  forgetAction();
  const here = window.location.pathname + window.location.search;
  if (here.startsWith("/signin") || here.startsWith("/auth")) return;
  rememberReturn(here);
}
