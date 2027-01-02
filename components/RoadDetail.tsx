"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Community from "./Community";
import RoadPhotos from "./RoadPhotos";
import TruthRating from "./TruthRating";
import RoadCameras from "./RoadCameras";
import RoadWeather from "./RoadWeather";
import {
  distanceMi, endNames, lengthText, midpoint, milesText, pavementKnown, pct, scoreColor, scoreInk,
  STATUS_LABEL, streetViewLink,
} from "@/lib/roads";
import { roadLinks } from "@/lib/roadDirections";
import type { LoadedRoad } from "@/lib/types";
import type { RoadOnMap } from "@/lib/roadData";
import SpotFacts from "./spots/SpotFacts";
import PublicMapPanel from "./spots/PublicMapPanel";
import SaveRoad from "./SaveRoad";
import KeepOffline from "./KeepOffline";
import AddToRoute from "./AddToRoute";
import { decodePolyline } from "@/lib/polyline";
import { lineMiles, spotLabel, type Spot } from "@/lib/spots";
import { spotStretch } from "@/lib/stretch";
import { useMapShell } from "@/lib/mapShell";
import { useNameTaps } from "./shell/useEggs";
import { AwayIcon, BackIcon, CheckIcon, CloseIcon, LengthIcon, NextIcon, OutIcon, PinIcon, ShareIcon } from "./ActionIcons";
import { bountyPoints, isBounty } from "@/lib/bounties";
import { ask } from "@/lib/ask";
import { roadPath } from "@/lib/addedRoads";
import { canKeepSpot } from "@/lib/offline";
import { useAuth } from "./AuthProvider";
import { fullTitle, roadHeading } from "@/lib/nicknames";
import type { RoadMore } from "@/lib/roadPage";

interface Props {
  /** A light road (just opened) shows its name and scores; the facts follow with the full one. */
  road: RoadOnMap;
  units: "imperial" | "metric";
  origin: [number, number];
  originName: string;
  onClose: () => void;
  /** Where the back button goes, when it isn't all roads. */
  backLabel?: string;
  /** Opened from a saved spot on this road: shown on top. */
  spot?: Spot | null;
  /** Good roads near it and its state's and city's pages (plan 192), on the road's own page. */
  more?: RoadMore | null;
}

export const SCORE_ROWS: { key: Exclude<keyof LoadedRoad["scores"], "pavement_known" | "surface" | "quiet">; label: string; help: string }[] = [
  { key: "twisty", label: "Twisty", help: "Cornering, braking, and direction changes the curves ask for, compared with five race tracks capped at 55 mph. 70 is track average. The speed limit doesn't change it." },
  { key: "speed", label: "Speed", help: "How much the speed limit holds you back. High when the curves already set the pace, even with a low limit; low on a straight road with a low limit." },
  { key: "pavement", label: "Pavement", help: "How smooth and sound the pavement is: federal road measurements, some states' own surveys, members' ratings, and people's checks. A road nobody has measured shows \"not measured\", and its pavement counts as so-so (55) and never raises the score." },
  { key: "flow", label: "Flow", help: "Few stop signs, signals, and side roads." },
  { key: "elevation", label: "Elevation", help: "Climbs and dips along the road." },
  { key: "scenic", label: "Scenic", help: "Mountains and views, coast and big lakes, forest, open desert and range, and water along the road. Towns count against it." },
];

function Profile({ ft }: { ft: number[] }) {
  if (ft.length < 2) return null;
  const lo = Math.min(...ft);
  const hi = Math.max(...ft);
  const span = Math.max(hi - lo, 30);
  const w = 300;
  const h = 70;
  const pts = ft.map((v, i) => `${(i / (ft.length - 1)) * w},${h - 6 - ((v - lo) / span) * (h - 14)}`);
  return (
    <svg className="profile" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`0,${h} ${pts.join(" ")} ${w},${h}`} className="profile-fill" />
      <polyline points={pts.join(" ")} className="profile-line" />
    </svg>
  );
}

/** What the full road adds below the scores: limit, surface, elevation, stops, scenery. */
function RoadFacts({ road: r }: { road: LoadedRoad }) {
  const e = r.elevation;
  const hasHeights = e.min_ft !== null && e.max_ft !== null;
  const scenery = [
    (r.scenery.big_water ?? 0) >= 0.1 ? `${pct(r.scenery.big_water!)} along the coast or a big lake` : null,
    (r.scenery.terrain ?? 0) >= 0.6 ? "Mountains around" : (r.scenery.terrain ?? 0) >= 0.25 ? "Hills around" : null,
    (r.scenery.overlook ?? 0) >= 0.3 ? "Views from up high" : null,
    (r.scenery.open ?? 0) * (r.scenery.rugged ?? 0) >= 0.3 ? "Open desert or range country" : null,
    (r.scenery.forest ?? 0) >= 0.05 ? `${pct(r.scenery.forest!)} forest` : null,
    (r.scenery.water ?? 0) >= 0.05 ? `${pct(r.scenery.water!)} near water` : null,
    (r.scenery.wetland ?? 0) >= 0.05 ? `${pct(r.scenery.wetland!)} wetland` : null,
    r.scenery.byway ? `Part of ${r.scenery.byway}` : null,
  ].filter(Boolean);
  const stops = [
    r.stops.stops ? `${r.stops.stops} stop ${r.stops.stops === 1 ? "sign" : "signs"}` : null,
    r.stops.signals ? `${r.stops.signals} ${r.stops.signals === 1 ? "signal" : "signals"}` : null,
    `${r.stops.junctions} side ${r.stops.junctions === 1 ? "road" : "roads"}`,
  ].filter(Boolean);

  return (
    <>
      <section aria-labelledby="road-facts">
        <h2 id="road-facts">The road</h2>
        <dl className="fact-rows">
          {roadHeading(r).title !== r.name && r.name !== r.ref && <Fact name="On the map">{r.name}</Fact>}
          <Fact name="Speed limit" note={r.speed.source !== "posted" ? r.speed.note : null}>{sentence(r.speed.text)}</Fact>
          <Fact name="Surface">{sentence(r.surface.text)}</Fact>
          {r.pavement?.why && <Fact name="Pavement">{sentence(r.pavement.why)}</Fact>}
          {r.pavement?.traffic_aadt != null && (
            <Fact name="Traffic" note="State traffic count">About {r.pavement.traffic_aadt.toLocaleString("en-US")} vehicles a day</Fact>
          )}
          <Fact name="Stops">{stops.join(", ")}</Fact>
        </dl>
      </section>
      {(hasHeights || scenery.length > 0) && (
        <section aria-labelledby="road-land">
          <h2 id="road-land">{hasHeights ? (scenery.length ? "Elevation and scenery" : "Elevation") : "Scenery"}</h2>
          {hasHeights && <Profile ft={e.profile_ft} />}
          <dl className="fact-rows">
            {hasHeights && <Fact name="Climbs">{e.climb_ft} ft up, {e.descent_ft} ft down</Fact>}
            {hasHeights && <Fact name="Height">{e.min_ft} to {e.max_ft} ft</Fact>}
            {scenery.length > 0 && <Fact name="Scenery">{scenery.join(", ")}</Fact>}
          </dl>
        </section>
      )}
    </>
  );
}

const sentence = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** One line of a card: what it is on the left, the answer on the right. */
function Fact({ name, note, children }: { name: string; note?: string | null; children: React.ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}{note && <span className="fine">{note}</span>}</dd>
    </div>
  );
}

export default function RoadDetail({ road: r, units, origin, originName, onClose, backLabel = "All roads", spot = null, more = null }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const tapName = useNameTaps(r.id);
  const shell = useMapShell();
  const { user } = useAuth();
  const [copied, setCopied] = useState(false);
  // Which explanation is open: a score's, or the status chip's. Tapped open,
  // since phones can't show hover text (11.82).
  const [help, setHelp] = useState<string | null>(null);
  const toggle = (k: string) => setHelp((h) => (h === k ? null : k));
  useEffect(() => {
    // Without scrolling: the sheet may still be sliding in, and phones would
    // scroll the whole screen up to show the name (13.4).
    heading.current?.focus({ preventScroll: true });
    setCopied(false);
    setHelp(null);
  }, [r.id]);

  const s = r.scores.overall;
  const head = roadHeading(r);
  async function share() {
    const url = spot ? `${window.location.origin}/?spot=${spot.id}` : `${window.location.origin}${roadPath(r)}`;
    const title = fullTitle(r);
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        // Fall back to copying when the share sheet is closed or missing.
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
    <article className="detail road-view" aria-labelledby="road-title">
      {/* Name and score first, then what you can do (plan 27): at half height the
          sheet shows what you opened. The close button goes back (All roads, or a page). */}
      <div className="detail-bar">
        <div className="detail-title">
          {/* Tapping the score counts toward the drive egg too (plan 65): on desktop it's right by the name. */}
          <span className="badge" style={{ background: scoreColor(s), color: scoreInk(s) }} aria-label={`Overall ${s}`} onClick={tapName}>
            {s}
          </span>
          <h1 id="road-title" ref={heading} tabIndex={-1} onClick={tapName}>{head.title}</h1>
          <button type="button" className="detail-close" onClick={onClose} aria-label={backLabel} title={backLabel}>
            {backLabel === "All roads" ? <CloseIcon /> : <BackIcon />}
          </button>
        </div>
        <div className="detail-actions">
          <SaveRoad key={r.id} road={r} />
          <KeepOffline key={`k-${r.id}`} road={r} spot={spot && canKeepSpot(spot, user?.id) ? spot : null} />
          <button type="button" className="share act" onClick={share}>
            {copied ? <CheckIcon /> : <ShareIcon />}
            <span>{copied ? "Copied" : "Share"}</span>
          </button>
        </div>
      </div>

      {/* Its own scroll, outside the header, so nothing shows above it and each road starts at the top. */}
      <div className="detail-body" key={spot ? spot.id : r.id}>
      {spot && <SpotOnRoad spot={spot} road={r} />}
      <header className="detail-head">
        <div>
          {/* Where it is (status on the right), then its length and distance as pills (plan 34). */}
          <div className="road-place-row">
            <p className="road-place">
              {(head.also || r.near || r.state) && (
                <>
                  <PinIcon />
                  <span>{[head.also, [r.near && `Near ${r.near}`, r.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</span>
                </>
              )}
            </p>
            {r.added ? (
              r.added.by && <Link className="chip" href={`/u/${r.added.by.username}`}><span className="pill-text">Added by {r.added.by.display_name}</span></Link>
            ) : r.status === "candidate" ? (
              <button type="button" className="chip chip-help" aria-expanded={help === "status"} onClick={() => toggle("status")}>
                <span className="pill-text">{STATUS_LABEL[r.status]} <span aria-hidden="true">?</span></span>
              </button>
            ) : (
              <span className="chip"><span className="pill-text">{STATUS_LABEL[r.status]}</span></span>
            )}
          </div>
          <p className="road-pills">
            <span className="road-pill"><LengthIcon /><span className="pill-text">{lengthText(r, units)} long</span></span>
            <span className="road-pill">
              <AwayIcon />
              <span className="pill-text">
                {milesText(distanceMi(r, origin))} {originName === "you" ? "away" : `from ${originName.replace(/^the /, "")}`}
              </span>
            </span>
            {r.category === "gravel" && <span className="chip warn"><span className="pill-text">Gravel or dirt</span></span>}
            {r.one_way && <span className="chip"><span className="pill-text">One-way</span></span>}
            {r.clearance === "high" && <span className="chip warn"><span className="pill-text">High clearance recommended</span></span>}
            {r.category === "unsure" && <span className="chip warn"><span className="pill-text">Surface needs a check</span></span>}
          </p>
          {r.added?.about && <p className="spot-detail-desc">{r.added.about}</p>}
          {help === "status" && <p className="fine">Found from map data. Members haven&apos;t verified it yet.</p>}
        </div>
      </header>

      {isBounty(r) && (
        <section className="bounty" aria-labelledby="bounty-title">
          <h2 id="bounty-title">Bounty: +{bountyPoints(r)} rep</h2>
          <p>
            This road&apos;s surface needs a check ({(r.excluded[0] ?? "surface unclear").replace(/ \(needs a check\)$/, "")}).
            Seen it? Review it below with what you found: paved, gravel or dirt, private or gated, or closed. When three
            members say the same and the site admin confirms it, everyone who answered earns the rep.
          </p>
          <p className="fine">
            A locked gate or a &ldquo;No trespassing&rdquo; sign is a full answer: never go past one. Answer after your
            drive or ride, not while you&apos;re on the road. Wrong answers cost rep. Accounts earn rep once they&apos;re a week old.
          </p>
        </section>
      )}

      {r.category !== "drivers" && r.excluded.length > 0 && (
        <p className="note warn">Not on the Driver&apos;s roads list: {r.excluded.join("; ")}.</p>
      )}

      {r.park && (
        <p className="note">
          A dirt road in {r.park}. Rain and snow can close park roads, so check the park&apos;s road conditions before you go.
        </p>
      )}

      <dl className="scores">
        {SCORE_ROWS.map((row) => (
          <div key={row.key} className="score-row">
            <dt>
              <button type="button" className="score-help" aria-expanded={help === row.key} onClick={() => toggle(row.key)} title={row.help}>
                {row.label}
              </button>
            </dt>
            <dd>
              {row.key === "pavement" && !pavementKnown(r.scores) ? (
                <b className="fine">Not measured</b>
              ) : (
                <>
                  <span className="bar" aria-hidden="true">
                    <span style={{ width: `${r.scores[row.key]}%`, background: scoreColor(r.scores[row.key]) }} />
                  </span>
                  <b>{r.scores[row.key]}</b>
                </>
              )}
            </dd>
            {help === row.key && <dd className="score-why fine">{row.help}</dd>}
          </div>
        ))}
      </dl>
      <RoadWeather points={r.length_m > 16_000 ? [midpoint(r), r.start as [number, number], r.end as [number, number]] : [midpoint(r)]} />
      <p className="fine">
        Overall needs both Twisty and Speed: a road scores well when its curves work the car or bike and the limit lets them.{" "}
        <Link href="/about#scoring">How scores work</Link>
      </p>

      {!r.light ? <RoadFacts road={r} /> : shell?.halfRoad === r.id ? (
        // Weak signal (11.81): the scores are here, the rest didn't load.
        <div className="note" role="alert">
          <p>The rest of this road&apos;s details didn&apos;t load. Check your connection and try again.</p>
          <p><button type="button" className="chip" onClick={() => shell.selectRoad(r.id)}>Try again</button></p>
        </div>
      ) : (
        <p className="fine" role="status">Loading the rest...</p>
      )}

      {/* The one who added it can take it off the public map (plan 133). */}
      {r.added && user?.id === r.added.owner && <PublicMapPanel spot={{ id: r.added.spot, name: r.name, public_status: "approved", public_note: null }} />}

      <RoadCameras line={r.coords as [number, number][]} />

      <RoadPhotos roadId={r.id} roadName={r.name} path={roadPath(r)} />

      {/* Keyed, so another road starts fresh: nothing from the last one carries over. */}
      <Community key={`c-${r.id}`} roadId={r.id} roadName={r.name} units={r.speed.units} needsCheck={isBounty(r)} path={roadPath(r)} />

      <TruthRating key={`t-${r.id}`} roadId={r.id} />

      <Directions key={`go-${r.id}`} road={r} you={originName === "you" ? origin : null} />

      {more && <MoreRoads more={more} units={units} />}

      <p className="fine credit">
        Road data &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>.
        Scores are estimates from map data. Follow posted limits and traffic laws.
      </p>
      </div>
    </article>
  );
}

/** Other good roads close by, then the lists this one's state and city have. */
function MoreRoads({ more, units }: { more: RoadMore; units: "imperial" | "metric" }) {
  const lists = [more.city && { ...more.city, in: "near" }, more.state && { ...more.state, in: "in" }].filter((l) => l !== null);
  if (!more.roads.length && !lists.length) return null;
  return (
    <section className="near-roads" aria-labelledby="near-roads">
      <h2 id="near-roads">More good roads nearby</h2>
      {more.roads.map((o) => (
        <Link key={o.id} className="go-line" href={`/road/${o.id}`} prefetch={false}>
          <span className="badge" style={{ background: scoreColor(o.overall), color: scoreInk(o.overall) }} aria-label={`Overall ${o.overall}`}>{o.overall}</span>
          <span className="near-road">
            <b>{o.title}</b>
            <span className="fine">{[o.near && `Near ${o.near}`, `${lengthText(o, units)} long`].filter(Boolean).join(" · ")}</span>
          </span>
        </Link>
      ))}
      {lists.map((l) => (
        <Link key={l.href} className="go-line" href={l.href} prefetch={false}>
          <span>Best roads {l.in} {l.name}</span><NextIcon />
        </Link>
      ))}
    </section>
  );
}

/** Which end to head for, then the app to open it in (plan 80). Starts on the end nearer to you, when the map knows where you are. */
function Directions({ road: r, you }: { road: LoadedRoad; you: [number, number] | null }) {
  const names = endNames(r);
  const ends = [r.start, r.end] as [number, number][];
  const [picked, setPicked] = useState<number | null>(null);
  const near = you && !r.one_way && lineMiles([you, ends[1]]) < lineMiles([you, ends[0]]) ? 1 : 0;
  const end = picked ?? near;
  const [whole, setWhole] = useState(true);
  return (
    <section className="go go-road" aria-label="Directions">
      <h2>Get directions</h2>
      {r.one_way ? <p className="fine">Part of this road is one-way, so these start where you can drive in.</p> : (
        <div className="go-ends" role="group" aria-label="Which end to start from">
          {names.map((name, i) => (
            <button key={name} type="button" aria-pressed={end === i} onClick={() => setPicked(i)}>
              From the {name}{r.meets?.[i] && <span className="go-meets">at {r.meets[i]}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="go-ends" role="group" aria-label="How far">
        <button type="button" aria-pressed={whole} onClick={() => setWhole(true)}>Whole road</button>
        <button type="button" aria-pressed={!whole} onClick={() => setWhole(false)}>Just to the road</button>
      </div>
      <div className="go-apps">
        {roadLinks(r.coords, end ? 1 : 0, whole).map((l) => (
          <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" aria-label={`${l.label}, from the ${names[end]}${whole && l.label !== "Waze" ? `, all the way to the ${names[1 - end]}` : ""}`}>{l.label}</a>
        ))}
      </div>
      <p className="fine">
        {whole
          ? `One stop just past the turn onto the road, then the ${names[1 - end]}. Your app may ask you to tap Continue at the stop. Waze takes one place, so it only gets you onto the road.`
          : "Ends just past the turn onto the road, so your app calls the turn."}
      </p>
      <p className="fine">Opens your own navigation app. Plan your trip before you head out.</p>
      <div className="go-more">
        <AddToRoute road={r} />
        <a className="go-line" href={streetViewLink(midpoint(r))} target="_blank" rel="noopener noreferrer">
          <span>Street View near the middle</span><OutIcon />
        </a>
        {r.osm_way_ids?.[0] && (
          <a className="go-line" href={`https://www.openstreetmap.org/way/${r.osm_way_ids[0]}`} target="_blank" rel="noopener noreferrer">
            <span>View on OpenStreetMap</span><OutIcon />
          </a>
        )}
      </div>
    </section>
  );
}

/** A saved spot on a scored road: its name, who added it, its groups, and how much of the road it covers. */
function SpotOnRoad({ spot, road }: { spot: Spot; road: LoadedRoad }) {
  const model = useMapShell()?.stretchModel;
  const stretch = spot.line ? lineMiles(decodePolyline(spot.line)) : null;
  const roadMi = lineMiles(road.coords);
  const own = spotStretch(spot, road, model);
  const part = !!own || (stretch !== null && stretch < roadMi * 0.9);
  // A stretch picked by start and end points: its length is that share of the road.
  const shownMi = own ? roadMi * (own.f1 - own.f0) : stretch;
  return (
    <section className="spot-on-road" aria-label="Saved spot">
      <p className="fine">Saved spot</p>
      <h2 className="spot-on-road-name">{spot.name}</h2>
      <p className="fine">
        {[spotLabel(spot), shownMi !== null ? `${shownMi.toFixed(1)} mi` : null].filter(Boolean).join(" · ")}
        {part && ` of this road's ${roadMi.toFixed(1)} mi.`}
      </p>
      {own ? (
        <div className="stretch-scores" aria-label="Scores for this stretch">
          <span className="badge" style={{ background: scoreColor(own.scores.overall), color: scoreInk(own.scores.overall) }}>{own.scores.overall}</span>
          <span>
            <b>This stretch</b>
            <span className="fine"> Twisty {own.scores.twisty} · Speed {own.scores.speed} · Elevation {own.scores.elevation}</span>
          </span>
        </div>
      ) : part ? (
        <p className="fine">Scores below are for the whole road. This stretch gets its own once the road data is refreshed.</p>
      ) : null}
      {own && <p className="fine">Pavement, flow, and scenery below are for the whole road.</p>}
      {spot.description && <p>{spot.description}</p>}
      <SpotFacts spot={spot} />
    </section>
  );
}
