/**
 * Sign in with Google (13.0), without Google's script or a pop-up: the page goes
 * to Google and comes back to /auth/google with a signed ID token after the #,
 * which Supabase checks. Only the email address is asked for, not the name or
 * photo. A pop-up can't be relied on in the installed app, and Google's own
 * button always asks for the name and photo.
 */

/** Where Google may send people back to: these are listed in the Google project. */
const ORIGINS = new Set(["https://sundayline.app", "http://localhost:3210"]);

// Browsers inside other apps. Google refuses to sign anyone in there.
const IN_APP = /FBAN|FBAV|FB_IAB|Instagram|Barcelona|musical_ly|BytedanceWebview|TikTok|Snapchat|Twitter|LinkedInApp|Pinterest\/|GSA\/|\bLine\/|MicroMessenger|; wv\)/i;

export function googleWorksHere(clientId: string, origin: string, userAgent: string): boolean {
  return Boolean(clientId) && ORIGINS.has(origin) && !IN_APP.test(userAgent);
}

/** One sign-in on its way. Kept in this browser until Google sends it back. */
export interface GoogleTry {
  state: string;
  nonce: string;
  at: number;
}

const KEY = "sl-google";
/** A try older than this has been left. */
const FRESH_MS = 15 * 60_000;

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function random(): string {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}

export async function sha256Hex(text: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}

/** Google's page for this try. It gets the hashed nonce; Supabase gets the plain one and compares. */
export async function googleUrl(clientId: string, origin: string, t: GoogleTry): Promise<string> {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${origin}/auth/google`,
    response_type: "id_token",
    scope: "openid email",
    state: t.state,
    nonce: await sha256Hex(t.nonce),
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Remember a new try and return Google's address for it. Throws if this browser can't. */
export async function startGoogle(clientId: string): Promise<string> {
  const t: GoogleTry = { state: random(), nonce: random(), at: Date.now() };
  localStorage.setItem(KEY, JSON.stringify(t));
  return googleUrl(clientId, window.location.origin, t);
}

/** The saved try, once: it is forgotten as it's read. */
export function takeTry(): GoogleTry | null {
  try {
    const raw = localStorage.getItem(KEY);
    localStorage.removeItem(KEY);
    return raw ? (JSON.parse(raw) as GoogleTry) : null;
  } catch {
    return null;
  }
}

export type GoogleReturn = { token: string; nonce: string } | { problem: "cancelled" | "failed" };

/** What Google sent back after the #. Nothing counts unless this browser asked for it, just now. */
export function readReturn(hash: string, t: GoogleTry | null, now: number): GoogleReturn {
  const q = new URLSearchParams(hash.replace(/^#/, ""));
  if (!t || !t.state || q.get("state") !== t.state || now < t.at || now - t.at > FRESH_MS) return { problem: "failed" };
  if (q.get("error")) return { problem: q.get("error") === "access_denied" ? "cancelled" : "failed" };
  const token = q.get("id_token");
  return token ? { token, nonce: t.nonce } : { problem: "failed" };
}
