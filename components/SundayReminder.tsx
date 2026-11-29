"use client";

import { useEffect, useState } from "react";
import { pushState, turnPushOn, type PushState } from "@/lib/push";
import { getSupabase } from "@/lib/supabase";
import { saveSundayArea, savedSundayArea } from "@/lib/sundayLine";

/**
 * "Remind me on Saturdays" (12.3). The database keeps only that they want it;
 * the part of the map it opens to stays on this device.
 */
export default function SundayReminder({ area, userId }: { area: string; userId: string }) {
  // Null until known, and if the database doesn't have it yet.
  const [on, setOn] = useState<boolean | null>(null);
  const [mine, setMine] = useState<string | null>(null);
  const [push, setPush] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setMine(savedSundayArea());
    getSupabase()?.from("sunday_line_reminders").select("user_id").eq("user_id", userId).maybeSingle()
      .then(({ data, error: e }) => { if (live) setOn(e ? null : Boolean(data)); });
    pushState().then((s) => { if (live) setPush(s); }).catch(() => {});
    return () => { live = false; };
  }, [userId]);

  function keepArea(a: string | null) {
    saveSundayArea(a);
    setMine(a);
  }

  async function set(next: boolean) {
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    setError(null);
    const { error: e } = next
      ? await sb.from("sunday_line_reminders").insert({ user_id: userId })
      : await sb.from("sunday_line_reminders").delete().eq("user_id", userId);
    setBusy(false);
    if (e && e.code !== "23505") {
      setError("Couldn't save that. Try again in a moment.");
      return;
    }
    setOn(next);
    keepArea(next ? area : null);
  }

  async function allow() {
    setBusy(true);
    setError(null);
    try {
      setPush(await turnPushOn());
    } catch {
      setError("Couldn't turn on notifications. Check your connection and try again.");
    }
    setBusy(false);
  }

  if (on === null) return null;
  return (
    <section className="push-box" aria-label="Saturday reminder">
      {on ? (
        <>
          <p>
            <b>Saturday reminder on.</b>{" "}
            {mine === area ? "It opens to this part of the map on this device."
              : mine ? "It opens to another part of the map on this device."
              : "Pick where it opens on this device."}
          </p>
          {mine !== area && <button type="button" className="button small" onClick={() => keepArea(area)}>Open it here</button>}
          {push === "off" && (
            <button type="button" className="button small" disabled={busy} onClick={allow}>Turn on notifications on this device</button>
          )}
          {push === "ios-install" && (
            <p className="fine">On an iPhone or iPad, add Sunday Line to your Home Screen to get it as a notification. It also shows behind the bell.</p>
          )}
          {(push === "blocked" || push === "unsupported") && <p className="fine">On this device it shows behind the bell only.</p>}
          <button type="button" className="button ghost small" disabled={busy} onClick={() => set(false)}>Turn off</button>
        </>
      ) : (
        <>
          <p>Get a reminder on Saturdays at 11 AM Central when the new line is up.</p>
          <button type="button" className="button small" disabled={busy} onClick={() => set(true)}>Remind me on Saturdays</button>
        </>
      )}
      {error && <p className="hint warn" role="alert">{error}</p>}
    </section>
  );
}
