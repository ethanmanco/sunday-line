"use client";

import { OfflineIcon } from "./ActionIcons";
import { useEffect, useState } from "react";
import { forgetOffline, keepOffline, keptRoads, keptSpot, offlineSupported, sizeText, type Keepable, type KeptRoad } from "@/lib/offline";
import { useMapShell } from "@/lib/mapShell";
import type { RoadOnMap } from "@/lib/roadData";
import type { RoadScore, Spot } from "@/lib/spots";

/** Keeping one thing on this device: whether it is, how far along, and the tap that changes it. */
function useKeep(find: (list: KeptRoad[]) => KeptRoad | null, load: () => Keepable | Promise<Keepable>, say: (note: string) => void) {
  const [supported, setSupported] = useState(false);
  const [list, setList] = useState<KeptRoad[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  useEffect(() => {
    setSupported(offlineSupported());
    const update = () => setList(keptRoads());
    update();
    window.addEventListener("sl-offline", update);
    return () => window.removeEventListener("sl-offline", update);
  }, []);
  const kept = find(list);

  async function toggle() {
    if (progress !== null) return;
    if (kept) {
      await forgetOffline(kept.id);
      say("Removed from this device");
      return;
    }
    setProgress(0);
    try {
      const k = await keepOffline(await load(), setProgress);
      say(`Kept on this device for no signal (${sizeText(k.bytes)})`);
    } catch (e) {
      say(e instanceof Error ? e.message : "Couldn't save it. Try again.");
    } finally {
      setProgress(null);
    }
  }
  return { supported, kept: !!kept, progress, toggle };
}

/**
 * "Keep offline" on a road's or spot's page (11.83, plan 135): saves it and the
 * map around it on this device, for places with no signal. Tap again to remove it.
 */
export default function KeepOffline({ road, spot, score }: { road?: RoadOnMap; spot?: Spot | null; score?: RoadScore | null }) {
  const [note, setNote] = useState<string | null>(null);
  const { supported, kept, progress, toggle } = useKeep(
    (list) => (road ? list.find((k) => k.id === road.id) ?? null : keptSpot(list, spot!)),
    () => ({ road, spot, score }), setNote,
  );

  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(null), 5000);
    return () => window.clearTimeout(t);
  }, [note]);

  if (!supported) return null;
  const label = progress !== null ? `Saving for offline, ${Math.round(progress * 100)}%`
    : kept ? "Kept offline. Tap to remove it from this device" : `Keep offline: save this ${road || spot?.kind === "road" ? "road" : "spot"} and its map on this device`;
  return (
    <div className="save-road-box">
      <button type="button" className={`share save-road keep-offline act${kept ? " kept" : ""}`} aria-pressed={kept}
        // Light: its details are a moment away.
        aria-label={label} title={label} onClick={() => !road?.light && toggle()} disabled={progress !== null}>
        {progress !== null ? (
          <span className="keep-pct" aria-hidden="true">{Math.round(progress * 100)}%</span>
        ) : (
          <OfflineIcon kept={kept} />
        )}
        <span aria-hidden="true">{progress !== null ? "Saving" : "Offline"}</span>
      </button>
      {note && <span className="save-note" role="status">{note}</span>}
    </div>
  );
}

/** The same, as a chip on a card in Your spots. */
export function KeepSpotChip({ spot, onMessage }: { spot: Spot; onMessage: (m: string) => void }) {
  const shell = useMapShell();
  const { supported, kept, progress, toggle } = useKeep((list) => keptSpot(list, spot), async () => {
    const road = spot.kind === "road" ? await shell?.findRoad(spot) : null;
    if (road === undefined) throw new Error("Couldn't download this road. Check your connection.");
    return { spot, road, score: shell?.roadScore(spot.id) };
  }, (m) => onMessage(`${spot.name}: ${m[0].toLowerCase()}${m.slice(1)}`));
  if (!supported) return null;
  return (
    <button type="button" className="chip" aria-pressed={kept} disabled={progress !== null} onClick={toggle}
      aria-label={kept ? `${spot.name} is kept offline. Tap to remove it from this device` : `Keep ${spot.name} offline`}>
      {progress !== null ? `Saving ${Math.round(progress * 100)}%` : kept ? "Kept offline" : "Keep offline"}
    </button>
  );
}
