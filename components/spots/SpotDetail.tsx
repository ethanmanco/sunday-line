"use client";

import { CheckIcon, CloseIcon, ShareIcon } from "../ActionIcons";
import { useState } from "react";
import RoadDetail from "@/components/RoadDetail";
import SpotFacts from "./SpotFacts";
import RoadScorePanel from "./RoadScorePanel";
import PublicMapPanel from "./PublicMapPanel";
import Community from "@/components/Community";
import KeepOffline from "@/components/KeepOffline";
import RoadCameras from "@/components/RoadCameras";
import TruthRating from "@/components/TruthRating";
import { useAuth } from "@/components/AuthProvider";
import { canRateSpot, spotRatingId } from "@/lib/spotRatings";
import { decodePolyline } from "@/lib/polyline";
import { directionsLinks } from "@/lib/roads";
import SpotIcon from "@/components/spots/SpotIcon";
import { lineMiles, spotColors, spotLabel, type Spot } from "@/lib/spots";
import type { RoadOnMap } from "@/lib/roadData";
import { ask } from "@/lib/ask";
import { canKeepSpot, keptRoads, keptSpot } from "@/lib/offline";
import { useMapShell } from "@/lib/mapShell";
type Units = "imperial" | "metric";

/**
 * A spot opened on the home map, laid out like a road. A road-spot on a
 * scored road shows that road's stats with the spot on top.
 */
export default function SpotDetail({ spot, road, units, origin, originName, onClose }: {
  spot: Spot;
  road: RoadOnMap | null;
  units: Units;
  origin: [number, number];
  originName: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const { user } = useAuth();
  const shell = useMapShell();
  if (road && !road.light) {
    return <RoadDetail road={road} units={units} origin={origin} originName={originName} onClose={onClose} spot={spot} />;
  }
  const line = spot.kind === "road" && spot.line ? decodePolyline(spot.line) : null;
  const miles = line ? lineMiles(line) : null;
  const go = directionsLinks([spot.lng, spot.lat]);

  async function share() {
    const url = `${window.location.origin}/?spot=${spot.id}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: spot.name, url });
        return;
      } catch {
        // Fall back to copying.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      await ask("Copy this link", "Done", { copy: url });
    }
  }

  return (
    <article className="detail" aria-labelledby="spot-title">
      <div className="detail-bar">
        <div className="detail-title">
          <SpotIcon spot={spot} colors={spotColors(spot, user?.id ?? null)} />
          <h1 id="spot-title" tabIndex={-1}>{spot.name}</h1>
          <button type="button" className="detail-close" onClick={onClose} aria-label="All roads" title="All roads">
            <CloseIcon />
          </button>
        </div>
        <div className="detail-actions">
          {(canKeepSpot(spot, user?.id) || keptSpot(keptRoads(), spot)) && <KeepOffline key={spot.id} spot={spot} score={shell?.roadScore(spot.id)} />}
          <button type="button" className="share act" onClick={share}>{copied ? <CheckIcon /> : <ShareIcon />}<span>{copied ? "Link copied" : "Share"}</span></button>
        </div>
      </div>
      <div className="detail-body" key={spot.id}>
        <header className="detail-head">
          <div>
            <p className="sub">{[spotLabel(spot), miles !== null ? `${miles.toFixed(1)} mi` : null].filter(Boolean).join(" · ")}</p>
          </div>
        </header>
        {spot.description && <p className="spot-detail-desc">{spot.description}</p>}
        <SpotFacts spot={spot} />
        {spot.kind === "road" && <RoadScorePanel spot={spot} />}
        {spot.kind === "road" && user?.id === spot.owner_id && <PublicMapPanel spot={spot} />}
        {line && <RoadCameras line={line} />}
        {/* A road that isn't a scored one is rated under its own ID (plan 73). */}
        {canRateSpot(spot) ? (
          <>
            <Community key={`c-${spot.id}`} roadId={spotRatingId(spot.id)} roadName={spot.name} units="mph" path={`/?spot=${spot.id}`} />
            <TruthRating key={`t-${spot.id}`} roadId={spotRatingId(spot.id)} />
          </>
        ) : spot.kind === "road" && user?.id === spot.owner_id && (
          <p className="fine">Ratings and reviews are public, so they open once this road is on the public map.</p>
        )}
        <section className="go" aria-label="Directions">
          <h2>Get directions</h2>
          <p className="fine">Opens your own navigation app. Plan your trip before you head out.</p>
          <p className="chips">
            {go.map((l) => (
              <a key={l.label} className="chip" href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a>
            ))}
          </p>
        </section>
      </div>
    </article>
  );
}
