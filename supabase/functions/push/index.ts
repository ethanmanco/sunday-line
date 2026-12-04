// Web push sender (11.43). The database calls this (pg_net) with a new
// notification's id; it sends that notification to the member's devices.
//
// It has no sign-in (the database can't make one), so the database sends a
// passphrase with each call (13.22) and anything without it is turned away.
// It only ever sends real notifications that haven't been pushed yet, to the
// member they belong to, and claims each one so it goes out once. It reaches
// the database only through two functions (claim_push, drop_push_device) that
// only the service role may run.
// Secrets (set with `supabase secrets set`):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY   the site's push keys
//   PUSH_FUNCTION_SECRET                  the passphrase; the same value is in
//                                         the database's Vault as push_function_secret
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { describe, pushText, type AppNotification } from "../_shared/notificationText.ts";

const SITE = "https://sundayline.app";

interface Device {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Same answer in the same time whatever the guess, so it can't be found a letter at a time. */
function sameText(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const SECRET = Deno.env.get("PUSH_FUNCTION_SECRET") ?? "";
const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";

Deno.serve(async (req) => {
  // Not set up: say so before claiming anything, so no notification is used up.
  if (!SECRET || !VAPID_PUBLIC || !VAPID_PRIVATE) {
    console.error("push: PUSH_FUNCTION_SECRET or the VAPID keys are not set");
    return new Response("not set up", { status: 500 });
  }
  if (req.method !== "POST" || !sameText(req.headers.get("x-push-secret") ?? "", SECRET)) {
    return new Response("forbidden", { status: 403 });
  }
  const body = await req.json().catch(() => null);
  const id = body?.id;
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) return new Response("bad request", { status: 400 });

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // Claim it: only fresh, unsent, unread notifications go out, and only once.
  const { data: n, error } = await sb.rpc("claim_push", { p_id: id });
  if (error) {
    console.error("push: claim failed", error.message);
    return new Response("claim failed", { status: 500 });
  }
  if (!n) return new Response("nothing to send");
  const devices = (n.devices ?? []) as Device[];
  if (!devices.length) return new Response("no devices");

  const note = n as AppNotification & { user_id: string };
  const { href } = describe(note, () => "a road");

  // Message text, the event's time zone, and the unread count come with the
  // claim (11.76, 11.77, 11.81): this function can't read those tables itself.
  const said = (n.said ?? null) as { body: string | null; photo: boolean } | null;
  const timeZone = note.event_id && note.kind.startsWith("event_") ? (n.timezone ?? "America/Chicago") : undefined;
  const { title, body: text } = pushText(note, () => "A road", said, timeZone);
  const count = typeof n.unread === "number" ? n.unread : null;

  const payload = JSON.stringify({
    title: title || "Sunday Line",
    body: text,
    badge: count ?? undefined,
    url: `${SITE}${href}`,
    // One notification per chat on the device; others stand alone.
    tag: note.kind === "message" && note.conversation_id ? `chat-${note.conversation_id}` : note.id,
  });

  webpush.setVapidDetails(SITE, VAPID_PUBLIC, VAPID_PRIVATE);
  let sent = 0;
  for (const d of devices) {
    try {
      await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, { TTL: 3600 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      // The device unsubscribed or the browser dropped it: forget it.
      if (code === 404 || code === 410) await sb.rpc("drop_push_device", { p_endpoint: d.endpoint });
      else console.error("push: send failed", code ?? (e as Error).message);
    }
  }
  return new Response(`sent ${sent} of ${devices.length}`);
});
