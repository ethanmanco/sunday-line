"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import SpotCard from "@/components/spots/SpotCard";
import { getSupabase, PROFILE_COLUMNS, type Profile } from "@/lib/supabase";
import { loadRoads, type Spot } from "@/lib/spots";
import { findSpotRoad } from "@/lib/spotRoad";

const SpotMap = dynamic(() => import("@/components/spots/SpotMap"), { ssr: false, loading: () => <div className="spot-map map-loading" /> });

/** On the map already, but not confirmed: a road the scored data doesn't have (plan 130). */
const toConfirm = (s: Spot) => s.kind === "road" && !s.road_id && !s.reviewed_at;

/** Site admin only: spots that tripped an automatic check, new roads to confirm, and recent approvals. */
export default function ReviewSpots() {
  const { ready, user } = useAuth();
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [pending, setPending] = useState<Spot[]>([]);
  const [recent, setRecent] = useState<Spot[]>([]);
  const [owners, setOwners] = useState<Record<string, Profile>>({});
  const [focus, setFocus] = useState<Spot | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  // A road drawn along one that's already scored isn't new, so it shouldn't earn rep.
  const [follows, setFollows] = useState<Record<string, string>>({});
  const [bbox, setBbox] = useState<[number, number, number, number] | null>(null);

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    const { data: ok } = await sb.rpc("am_site_admin");
    setAdmin(Boolean(ok));
    if (!ok) return;
    const [p, r] = await Promise.all([
      sb.from("spots").select("*").eq("public_status", "pending").order("submitted_at"),
      sb.from("spots").select("*").eq("public_status", "approved").order("submitted_at", { ascending: false }).limit(50),
    ]);
    const ps = (p.data as Spot[] | null) ?? [];
    const rs = (r.data as Spot[] | null) ?? [];
    setPending(ps);
    setRecent(rs);
    for (const s of [...ps, ...rs.filter(toConfirm)].filter((x) => x.kind === "road" && !x.road_id).slice(0, 20)) {
      findSpotRoad(s).then((road) => road && setFollows((m) => ({ ...m, [s.id]: road.name }))).catch(() => {});
    }
    const ids = [...new Set([...ps, ...rs].map((s) => s.owner_id))];
    if (ids.length) {
      const { data } = await sb.from("profiles").select(PROFILE_COLUMNS).in("id", ids);
      setOwners(Object.fromEntries(((data as Profile[] | null) ?? []).map((x) => [x.id, x])));
    }
  }, []);

  useEffect(() => {
    if (ready && user) load();
    else if (ready) setAdmin(false);
    loadRoads().then((d) => setBbox(d.bbox)).catch(() => setBbox([-125, 24, -66, 50]));
  }, [ready, user, load]);

  async function decide(s: Spot, approve: boolean) {
    await getSupabase()?.rpc("review_spot", { p_spot: s.id, p_approve: approve, p_note: notes[s.id] ?? "" });
    setFocus(null);
    load();
  }

  if (admin === null) return <div className="page narrow"><p>Loading...</p></div>;
  if (!admin) return <div className="page narrow"><h1>Not found</h1><p><Link href="/">Back to the roads</Link></p></div>;

  const by = (s: Spot) => owners[s.owner_id];
  const fresh = recent.filter(toConfirm);
  const done = recent.filter((s) => !toConfirm(s));
  const open = (s: Spot) => { setFocus(s); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const already = (s: Spot) => follows[s.id] && <span className="fine">Runs along {follows[s.id]}, which is already scored.</span>;
  return (
    <div className="page spots-page">
      <h1>Spot review</h1>
      <p className="lead">Spots that tripped an automatic check wait here. Everything else goes straight to the public map, and a new road earns its rep once you confirm it.</p>
      {bbox && (pending.length > 0 || fresh.length > 0 || focus) && (
        <SpotMap spots={focus ? [focus] : [...pending, ...fresh]} fallbackBbox={bbox} fitKey={focus?.id ?? "all"} />
      )}

      <h2>Waiting ({pending.length})</h2>
      {pending.length === 0 ? <p className="fine">Nothing waiting.</p> : (
        <ul className="spot-list">
          {pending.map((s) => (
            <SpotCard key={s.id} spot={s} showStatus onOpen={() => { setFocus(s); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
              <span className="fine">
                By {by(s) ? <Link href={`/u/${by(s)!.username}`}>{by(s)!.display_name}</Link> : "someone"}
                {s.submitted_at ? ` · ${new Date(s.submitted_at).toLocaleDateString()}` : ""}
              </span>
              {already(s)}
              <input
                className="review-note"
                aria-label={`Note for ${s.name}`}
                placeholder="Note to the person (optional)"
                maxLength={300}
                value={notes[s.id] ?? ""}
                onChange={(e) => setNotes({ ...notes, [s.id]: e.target.value })}
              />
              <button type="button" className="button small" onClick={() => decide(s, true)}>Approve</button>
              <button type="button" className="button ghost small" onClick={() => decide(s, false)}>Don&apos;t approve</button>
            </SpotCard>
          ))}
        </ul>
      )}

      {fresh.length > 0 && (
        <>
          <h2>New roads to confirm ({fresh.length})</h2>
          <p className="fine">On the public map already. Confirming gives the person 10 rep, or 20 if it scores well enough to be a driver&apos;s road.</p>
          <ul className="spot-list">
            {fresh.map((s) => (
              <SpotCard key={s.id} spot={s} onOpen={() => open(s)}>
                <span className="fine">By {by(s) ? <Link href={`/u/${by(s)!.username}`}>{by(s)!.display_name}</Link> : "someone"}</span>
                {already(s)}
                <button type="button" className="button small" onClick={() => decide(s, true)}>Confirm</button>
                <button type="button" className="link danger" onClick={() => decide(s, false)}>Take off the map</button>
              </SpotCard>
            ))}
          </ul>
        </>
      )}

      <h2>Recently on the public map</h2>
      {done.length === 0 ? <p className="fine">None yet.</p> : (
        <ul className="spot-list">
          {done.map((s) => (
            <SpotCard key={s.id} spot={s} onOpen={() => { setFocus(s); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
              <span className="fine">
                By {by(s)?.display_name ?? "someone"} · {s.reviewed_at ? "approved by you" : "passed the checks"}
              </span>
              <button type="button" className="link danger" onClick={() => decide(s, false)}>Take off the map</button>
            </SpotCard>
          ))}
        </ul>
      )}
    </div>
  );
}
