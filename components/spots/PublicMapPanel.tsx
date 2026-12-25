"use client";

import { useState } from "react";
import { ask } from "@/lib/ask";
import { useMapShell } from "@/lib/mapShell";
import type { Spot } from "@/lib/spots";
import { getSupabase } from "@/lib/supabase";

/**
 * On your own road's page: put it on the public map, or take it off (plan 133).
 * Before this, the only way was a small link in Your spots.
 */
export default function PublicMapPanel({ spot }: { spot: Pick<Spot, "id" | "name" | "public_status" | "public_note"> }) {
  const shell = useMapShell();
  // What it became here; the list this page came from catches up later.
  const [now, setNow] = useState<Spot["public_status"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const status = now ?? spot.public_status;
  const on = status === "approved" || status === "pending";

  async function change() {
    const sb = getSupabase();
    if (!sb) return;
    const yes = on
      ? await ask(`Take ${spot.name} off the public map? It stays in your spots and groups.`, "Take it off", { danger: true })
      : await ask(`Put ${spot.name} on the public map? Everyone can see the road, its description and your name. Private groups it's in stay hidden.`, "Submit it");
    if (!yes) return;
    setBusy(true);
    setError(false);
    const { data, error } = on
      ? await sb.rpc("withdraw_spot_public", { p_spot: spot.id })
      : await sb.rpc("submit_spot_public", { p_spot: spot.id });
    setBusy(false);
    if (error) return setError(true);
    setNow(on ? "none" : (data as Spot["public_status"]));
    shell?.reloadSpots();
  }

  return (
    <section className="requested-score" aria-label="Public map">
      <p className="score-ask">
        <button type="button" className={`button${on ? " ghost" : ""}`} onClick={change} disabled={busy}>
          {busy ? "One moment..." : on ? "Take off public map" : status === "rejected" ? "Submit again" : "Submit to public map"}
        </button>
        <span className="fine" role="status">
          {status === "approved" ? "On the public map. Anyone can find it."
            : status === "pending" ? "Waiting for a quick review."
            : status === "rejected" ? `Not accepted last time.${spot.public_note ? ` ${spot.public_note}` : ""}`
            : "Lets everyone find it, rate it and see who added it."}
        </span>
      </p>
      {error && <p className="hint warn" role="alert">That didn&apos;t work. Try again.</p>}
    </section>
  );
}
