"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { TRUTH_PARTS, type TruthKey } from "@/components/TruthRating";
import { roadsById, type RoadOnMap } from "@/lib/roadData";
import { ratedSpots, type RatedSpot } from "@/lib/spotRatings";
import { pavementKnown } from "@/lib/roads";
import { getSupabase } from "@/lib/supabase";
import { agreementText, spearman } from "@/lib/truth";

interface Rating {
  road_id: string;
  twisty: number | null;
  speed: number | null;
  pavement: number | null;
  flow: number | null;
  overall: number | null;
  note: string | null;
  updated_at: string;
}

/** The score each rating is checked against. */
function score(r: RoadOnMap, k: TruthKey): number | null {
  if (k === "pavement" && !pavementKnown(r.scores)) return null;
  return r.scores[k];
}

/** Site admin only (plan 14.1): your road ratings next to the scores, and how well they agree. */
export default function Ratings() {
  const { ready, user } = useAuth();
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [ratings, setRatings] = useState<Rating[]>([]);
  const [roads, setRoads] = useState<Record<string, RoadOnMap>>({});
  const [spots, setSpots] = useState<Record<string, RatedSpot>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    const { data: ok } = await sb.rpc("am_site_admin");
    setAdmin(Boolean(ok));
    if (!ok) return;
    const { data, error: err } = await sb.from("truth_ratings").select("*").order("updated_at", { ascending: false });
    if (err) return setError("Ratings aren't set up yet.");
    const rs = (data as Rating[] | null) ?? [];
    setRatings(rs);
    const found = await roadsById(rs.map((r) => r.road_id));
    setRoads(found);
    setSpots(await ratedSpots(rs.map((r) => r.road_id).filter((id) => !found[id])));
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (user) load();
    else setAdmin(false);
  }, [ready, user, load]);

  if (admin === null) return <div className="page narrow"><p>Loading...</p></div>;
  if (!admin) return <div className="page narrow"><h1>Not found</h1><p><Link href="/">Back to the roads</Link></p></div>;

  const rated = ratings.filter((r) => roads[r.road_id]);
  const agree = TRUTH_PARTS.map((p) => {
    const pairs = rated
      .map((r) => [r[p.key], score(roads[r.road_id], p.key)] as const)
      .filter((x): x is readonly [number, number] => x[0] != null && x[1] != null);
    return { ...p, n: pairs.length, r: spearman(pairs.map((x) => x[0]), pairs.map((x) => x[1])) };
  });
  // Biggest disagreements first: your Overall (1 to 5 as 0 to 100) against the score.
  const gap = (r: Rating) => (r.overall == null ? -1 : Math.abs((r.overall - 1) * 25 - roads[r.road_id].scores.overall));
  const rows = [...rated].sort((a, b) => gap(b) - gap(a));

  return (
    <div className="page narrow">
      <h1>Your road ratings</h1>
      <p className="lead">
        Rate roads you know from each road&apos;s page (the &quot;Your rating&quot; box, only you see it). The scores are checked
        against these: the closer the order of your ratings and the scores, the stronger the agreement.
      </p>
      {error && <p className="note warn">{error}</p>}
      <h2>Agreement ({rated.length} roads)</h2>
      <ul>
        {agree.map((a) => (
          <li key={a.key}>
            <b>{a.label}:</b> {agreementText(a.r)}{a.n ? `, ${a.n} roads` : ""}
            {a.key === "pavement" && " (roads with measured or checked pavement only)"}
          </li>
        ))}
      </ul>
      <h2>Your ratings, biggest disagreement first</h2>
      {!rows.length && <p className="fine">None yet.</p>}
      <ul className="truth-list">
        {rows.map((r) => {
          const road = roads[r.road_id];
          return (
            <li key={r.road_id}>
              <Link href={`/road/${r.road_id}`}>{road.name}</Link>{road.near ? <span className="fine"> near {road.near}</span> : null}
              <div className="fine">
                {TRUTH_PARTS.map((p) => `${p.label}: you ${r[p.key] ?? "-"}, score ${score(road, p.key) ?? "not measured"}`).join(" · ")}
              </div>
              {r.note && <div className="fine">{r.note}</div>}
            </li>
          );
        })}
      </ul>
      {Object.keys(spots).length > 0 && (
        <>
          <h2>Roads from the public map</h2>
          <p className="fine">Not in the scored list, so they aren&apos;t part of the agreement above.</p>
          <ul className="truth-list">
            {ratings.filter((r) => spots[r.road_id]).map((r) => (
              <li key={r.road_id}>
                <Link href={`/?spot=${spots[r.road_id].id}`}>{spots[r.road_id].name}</Link>
                <div className="fine">{TRUTH_PARTS.map((p) => `${p.label}: you ${r[p.key] ?? "-"}`).join(" · ")}</div>
                {r.note && <div className="fine">{r.note}</div>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
