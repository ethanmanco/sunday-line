import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database as Generated } from "./database.types";
import { thumbPath } from "./images";

// Both values are public. Row level security in the database decides what
// anyone can read or change.
const URL = projectUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || undefined;

/** Accepts the full project URL or just the project ID. Anything else turns
 * accounts off instead of breaking the page. */
function projectUrl(raw: string | undefined): string | undefined {
  const v = raw?.trim().replace(/\/+$/, "");
  if (!v) return undefined;
  if (/^[a-z0-9]{20}$/.test(v)) return `https://${v}.supabase.co`;
  return /^https?:\/\/[^\s/]+/.test(v) ? v : undefined;
}

/**
 * The database's types, made from the migrations (npm run db:types). One change:
 * Postgres functions take null for any argument, which the generator can't say,
 * so every function argument here also allows null.
 */
type Functions = Generated["public"]["Functions"];
export type Database = Omit<Generated, "public"> & {
  public: Omit<Generated["public"], "Functions"> & {
    Functions: {
      [F in keyof Functions]: Omit<Functions[F], "Args"> & {
        Args: { [A in keyof Functions[F]["Args"]]: Functions[F]["Args"][A] | null };
      };
    };
  };
};

/** For server-side reads with the public key (share previews, page titles). */
export const supabaseRest = URL && KEY ? { url: URL, key: KEY } : null;

let client: SupabaseClient<Database> | null = null;

/** True when this build has Supabase settings (accounts and ratings turn on). */
export const accountsEnabled = Boolean(URL && KEY);

/** True when the sign-in email has the 6-digit code (our own template, which
 * Supabase only allows with a custom email sender). Otherwise it has a link only. */
// The sign-in email carries a 6-digit code (supabase/templates/sign_in.html in
// the Supabase dashboard), so the sign-in page asks for it. That's what lets the
// installed app sign in: on iPhone a tapped link opens the browser, not the app.
// NEXT_PUBLIC_EMAIL_HAS_CODE=0 switches back to link-only.
export const emailHasCode = process.env.NEXT_PUBLIC_EMAIL_HAS_CODE !== "0";

/** The browser Supabase client, or null when accounts are not set up. */
export function getSupabase(): SupabaseClient<Database> | null {
  if (!accountsEnabled || typeof window === "undefined") return null;
  // Implicit flow: the emailed sign-in link works on any device, not only the
  // browser that asked for it. Sessions live in this browser's storage. A
  // sign-in in the address bar is never picked up on its own (plan 19.8): any
  // link could carry one, so only /auth/confirm takes it, after asking.
  if (!client) {
    try {
      client = createClient<Database>(URL!, KEY!, {
        auth: { flowType: "implicit", persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      });
    } catch {
      return null; // A bad setting should hide accounts, not break the road pages.
    }
  }
  return client;
}

let countClient: SupabaseClient<Database> | null = null;

/**
 * A client with no sign-in, for the visit counter (plan 19): counting a visit
 * never sends who is visiting, only the publishable key every visitor has.
 */
export function getCountClient(): SupabaseClient<Database> | null {
  if (!accountsEnabled || typeof window === "undefined") return null;
  if (!countClient) {
    try {
      countClient = createClient<Database>(URL!, KEY!, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "sl-count" },
      });
    } catch {
      return null;
    }
  }
  return countClient;
}

/** The database's own words when a limit is hit (errcode 54000), or null. */
export function limitMessage(error: { code?: string | null; message?: string | null } | null | undefined): string | null {
  return error?.code === "54000" && error.message ? error.message : null;
}

/** Usernames: 3 to 20 lowercase letters, numbers, or underscores (the database enforces this too). */
export const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

/** Kept in step with the username_not_reserved check in the database. */
export const RESERVED_USERNAMES = new Set([
  "admin", "administrator", "support", "help", "sundayline", "sunday_line", "official", "staff",
  "mod", "moderator", "root", "system", "api", "about", "me", "signin", "settings", "null", "undefined",
]);

/** Turns what someone typed into username form: lowercase, spaces to underscores, other symbols dropped. */
export function cleanUsername(raw: string): string {
  return raw.toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "").slice(0, 20);
}

export type PavementCondition = "smooth" | "patchy" | "rough" | "loose_gravel";
export type TrafficLevel = "empty" | "light" | "busy";
export type VehicleKind = "car" | "motorcycle";

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  bio: string | null;
  avatar_path: string | null;
  avatar_preset: string | null;
  banner_path: string | null;
  is_private: boolean;
  dm_policy: DmPolicy;
  spots_display: "all" | "selected" | "groups" | "none";
}

/** Extra columns only loaded for your own profile. */
export interface OwnProfile extends Profile {
  avatar_source_path: string | null;
  avatar_crop: CropBox | null;
  banner_source_path: string | null;
  banner_crop: CropBox | null;
}

export interface CropBox {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export type DmPolicy = "everyone" | "following" | "nobody";

/** Columns safe to show anyone. */
export const PROFILE_COLUMNS = "id, username, display_name, bio, avatar_path, avatar_preset, banner_path, is_private, dm_policy, spots_display";
export const OWN_PROFILE_COLUMNS = `${PROFILE_COLUMNS}, avatar_source_path, avatar_crop, banner_source_path, banner_crop`;

export interface Vehicle {
  id: string;
  user_id: string;
  kind: VehicleKind;
  year: number | null;
  make: string | null;
  model: string;
  /** A short note: mods, its story (13.9). */
  note: string | null;
  sort: number;
}

export interface VehiclePhoto {
  id: string;
  vehicle_id: string;
  user_id: string;
  path: string;
  sort: number;
  created_at: string;
}

/** Cover first, then upload order. */
export function sortPhotos<T extends { sort: number; created_at: string }>(photos: T[]): T[] {
  return [...photos].sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at));
}

export type GroupVisibility = "public" | "private";
export type JoinPolicy = "open" | "request";
export type GroupRole = "organizer" | "moderator" | "member";
export type GroupPermission = "approve" | "remove" | "invites" | "spots" | "events";

export const PERMISSION_LABEL: Record<GroupPermission, string> = {
  approve: "Approve join requests",
  remove: "Remove members",
  invites: "Make and revoke invite links",
  spots: "Add, accept, and publish group spots",
  events: "Create and change events (and see locations before they're shared)",
};

export interface Group {
  id: string;
  short_id: string;
  name: string;
  description: string | null;
  home_area: string | null;
  visibility: GroupVisibility;
  join_policy: JoinPolicy;
  created_at: string;
  avatar_path: string | null;
  avatar_source_path: string | null;
  avatar_crop: CropBox | null;
  banner_path: string | null;
  banner_source_path: string | null;
  banner_crop: CropBox | null;
  /** Palette index 0-6 (lib/spots GROUP_COLORS), 11.48. */
  color: number;
}

/** Group pictures are private files: short-lived signed links for people who can see the group. */
export async function signedGroupUrls(paths: (string | null)[]): Promise<Record<string, string>> {
  return signCached("group-images", paths.filter((p): p is string => !!p));
}

// Signed links are reused while they have time left (11.94). A fresh link is a
// new address, so the browser would download the same photo again; reusing it
// lets going back to a profile or group show photos from the browser's cache.
// Keyed by who is signed in, so a link is never handed to someone else.
const SIGN_SECONDS = 3600;
const signCache = new Map<string, { url: string | null; until: number }>();

async function signCached(bucket: string, paths: string[]): Promise<Record<string, string>> {
  const sb = getSupabase();
  const out: Record<string, string> = {};
  if (!sb || !paths.length) return out;
  const who = (await sb.auth.getSession()).data.session?.user.id ?? "anon";
  const now = Date.now();
  const need: string[] = [];
  for (const p of new Set(paths)) {
    const hit = signCache.get(`${who}|${bucket}|${p}`);
    if (hit && hit.until > now) {
      if (hit.url) out[p] = hit.url;
    } else need.push(p);
  }
  if (!need.length) return out;
  const { data } = await sb.storage.from(bucket).createSignedUrls(need, SIGN_SECONDS);
  const found = new Set<string>();
  for (const d of data ?? []) {
    if (!d.path || !d.signedUrl) continue;
    out[d.path] = d.signedUrl;
    found.add(d.path);
    // Hand it out for 50 of its 60 minutes, so a page never gets one about to lapse.
    signCache.set(`${who}|${bucket}|${d.path}`, { url: d.signedUrl, until: now + (SIGN_SECONDS - 600) * 1000 });
  }
  // Missing files (a photo without a small copy yet): don't ask again for a few minutes.
  for (const p of need) if (!found.has(p)) signCache.set(`${who}|${bucket}|${p}`, { url: null, until: now + 5 * 60_000 });
  return out;
}

/** Forget cached links for these files (after uploading or removing them). */
export function forgetSigned(bucket: string, paths: string[]) {
  for (const key of [...signCache.keys()]) if (paths.some((p) => key.endsWith(`|${bucket}|${p}`))) signCache.delete(key);
}

export interface GroupMember {
  group_id: string;
  user_id: string;
  role: GroupRole;
  permissions: string[];
  joined_at: string;
  person: Profile | null;
}

export interface ConversationSummary {
  id: string;
  kind: "direct" | "group";
  group_name: string | null;
  group_short_id: string | null;
  other_id: string | null;
  other_username: string | null;
  other_display_name: string | null;
  other_avatar_path: string | null;
  other_avatar_preset: string | null;
  last_message_at: string | null;
  last_body: string | null;
  last_has_media: boolean | null;
  last_sender_id: string | null;
  unread: number;
  can_send: boolean;
  /** Direct chats: your messages wait until they accept your follow request (11.75). */
  waiting: boolean;
}

export interface Message {
  id: string;
  conversation_id: string;
  /** null for posts from Sunday Line itself (event announcements). */
  sender_id: string | null;
  event_id?: string | null;
  body: string | null;
  media_path: string | null;
  media_kind: "image" | "gif" | null;
  created_at: string;
  edited_at: string | null;
  /** Removed by its sender: the words and photo are gone (plan 105). */
  deleted_at?: string | null;
}

/**
 * Signed links for chat photos (only people in the conversation get them).
 * Cached like the other photos (11.94), so catching up after the app resumes
 * doesn't re-sign, and re-download, every photo in the chat.
 */
export function signedChatUrls(paths: string[]): Promise<Record<string, string>> {
  return signCached("message-media", paths);
}

export interface Media {
  id: string;
  user_id: string;
  path: string;
  kind: "image" | "gif";
  caption: string | null;
  sort: number;
  created_at: string;
}

export type FollowStatus = "pending" | "accepted";

export function vehicleName(v: Pick<Vehicle, "year" | "make" | "model">): string {
  return [v.year, v.make, v.model].filter(Boolean).join(" ");
}

/** Road photos are public files (13.13). */
export function roadPhotoUrl(path: string): string {
  return `${URL}/storage/v1/object/public/road-photos/${path}`;
}

/** Avatars and banners are public files. */
export function publicImageUrl(path: string | null): string | null {
  return path && URL ? `${URL}/storage/v1/object/public/profile-images/${path}` : null;
}

/** Vehicle and gallery photos need a short-lived signed link (the database decides who may see them). */
export async function signedMediaUrls(paths: string[]): Promise<Record<string, string>> {
  return signCached("profile-media", paths);
}

/**
 * Links to the small copies of these gallery photos, keyed by the photo's own
 * path (11.94). Photos without one yet are left out; show the full photo then.
 */
export async function signedThumbUrls(paths: string[]): Promise<Record<string, string>> {
  const signed = await signCached("profile-media", paths.map(thumbPath));
  const out: Record<string, string> = {};
  for (const p of paths) if (signed[thumbPath(p)]) out[p] = signed[thumbPath(p)];
  return out;
}

/** How far you'd drive for a road (11.37): 1 skip it ... 4 worth a road trip. */
export type Worth = 1 | 2 | 3 | 4;
export type RoadFlag = "gravel" | "private" | "closed" | "police" | "paved";

export interface RoadRating {
  road_id: string;
  user_id: string;
  worth: Worth | null;
  local_best: boolean;
  flags: RoadFlag[];
  pavement: PavementCondition | null;
  traffic: TrafficLevel | null;
  vehicle: VehicleKind | null;
  drove_it: boolean;
  note: string | null;
  updated_at: string;
}

export interface RoadCommunity {
  road_id: string;
  ratings: number;
  worth_count: number;
  worth_skip: number;
  worth_nearby: number;
  worth_detour: number;
  worth_trip: number;
  local_best: number;
  drove_count: number;
  pavement_smooth: number;
  pavement_patchy: number;
  pavement_rough: number;
  pavement_loose_gravel: number;
  traffic_empty: number;
  traffic_light: number;
  traffic_busy: number;
  by_car: number;
  by_motorcycle: number;
  flag_gravel: number;
  flag_private: number;
  flag_closed: number;
  flag_police: number;
  reported_limit: number | null;
  reported_limit_count: number;
  flag_paved: number;
}

export const PAVEMENT_LABEL: Record<PavementCondition, string> = {
  smooth: "Smooth",
  patchy: "Some patches",
  rough: "Poor, broken up",
  loose_gravel: "Loose gravel on the surface",
};

/** The answers to "How far would you go for it?", best last. */
export const WORTH_LABEL: Record<Worth, string> = {
  1: "Skip it",
  2: "Fun if you're nearby",
  3: "Worth a detour",
  4: "Worth a road trip",
};
export const WORTH_HINT: Record<Worth, string> = {
  1: "Not worth driving for fun",
  2: "A good loop when you're already close",
  3: "Worth an hour's drive",
  4: "Worth planning a weekend around",
};

export const FLAG_LABEL: Record<RoadFlag, string> = {
  gravel: "Gravel or dirt road",
  private: "Private, gated, or no entry",
  closed: "Closed or doesn't go through",
  police: "Police often here",
  // Only offered on roads whose surface needs a check (11.78).
  paved: "Paved, I checked it",
};

export const TRAFFIC_LABEL: Record<TrafficLevel, string> = {
  empty: "Empty",
  light: "Light",
  busy: "Busy",
};

/** A tap waiting for a sign-in (lib/pendingAction.ts). */
export const PENDING_KEY = "sl-pending";

/**
 * Remember where to return after signing in (this browser only). Any tap still
 * waiting is dropped: they've moved on to something else.
 */
export function rememberReturn(path: string) {
  try {
    localStorage.removeItem(PENDING_KEY);
    localStorage.setItem("sl-return", path);
  } catch {
    // Storage blocked: signing in still works, it just lands on the profile page.
  }
}

export function takeReturn(): string | null {
  try {
    const v = localStorage.getItem("sl-return");
    localStorage.removeItem("sl-return");
    return v ? samePlace(v) : null;
  } catch {
    return null;
  }
}

/** A path on this site, or null: never another site, however it's written ("//x", "/\\x"). */
export function samePlace(path: string, origin = location.origin): string | null {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return null;
  try {
    const u = new globalThis.URL(path, origin); // URL here is the database's address
    return u.origin === origin ? u.pathname + u.search + u.hash : null;
  } catch {
    return null;
  }
}

/**
 * When this browser last asked for a sign-in email (plan 19). A sign-in link
 * opened here without that asks first, so a link someone else sent can't
 * quietly sign this browser in to their account.
 */
const ASKED_KEY = "sl-code-asked";

export function markCodeAsked() {
  try {
    localStorage.setItem(ASKED_KEY, String(Date.now()));
  } catch {
    // Storage blocked: the link will ask before signing in.
  }
}

/** Asked for a sign-in email in this browser in the last two hours. */
export function codeAskedHere(now = Date.now()): boolean {
  try {
    const at = Number(localStorage.getItem(ASKED_KEY));
    return at > 0 && now - at < 2 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

/** What signing out leaves behind on a shared device: where to go next, codes asked for, meets made. */
export function forgetDevice() {
  try {
    for (const k of Object.keys(localStorage)) {
      if (k === "sl-return" || k === ASKED_KEY || k.startsWith("sl-meet-")) localStorage.removeItem(k);
    }
  } catch {
    // Nothing to forget.
  }
}
