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
    <div className="plan-row">
      <p>
        <b>Saturday reminder{on ? " is on" : ""}</b>
        <span className="fine">
          {!on ? "Saturdays at 11 AM Central, when the new line is up."
            : mine === area ? "It opens to this part of the map on this device."
            : mine ? "It opens to another part of the map on this device."
            : "Pick where it opens on this device."}
          {on && push === "ios-install" && " On an iPhone or iPad, add Sunday Line to your Home Screen to get it as a notification. It also shows behind the bell."}
          {on && (push === "blocked" || push === "unsupported") && " On this device it shows behind the bell only."}
        </span>
      </p>
      <button type="button" className="button ghost" disabled={busy} onClick={() => set(!on)}>{on ? "Turn off" : "Remind me"}</button>
      {on && (mine !== area || push === "off") && (
        <div className="row">
          {mine !== area && <button type="button" className="button small" onClick={() => keepArea(area)}>Open it here</button>}
          {push === "off" && <button type="button" className="button small" disabled={busy} onClick={allow}>Turn on notifications on this device</button>}
        </div>
      )}
      {error && <p className="hint warn" role="alert">{error}</p>}
    </div>
  );
}
