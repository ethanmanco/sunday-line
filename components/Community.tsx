"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "./AuthProvider";
import { rememberAction, takeAction } from "@/lib/pendingAction";
import {
  accountsEnabled, FLAG_LABEL, getSupabase, PAVEMENT_LABEL, TRAFFIC_LABEL, WORTH_HINT, WORTH_LABEL,
  type PavementCondition, type RoadCommunity, type RoadFlag, type RoadRating, type TrafficLevel, type VehicleKind, type Worth,
} from "@/lib/supabase";

/** A written review; the author is left off when you can't see their profile (11.84). */
interface Note {
  user_id: string | null;
  display_name: string | null;
  username: string | null;
  worth: Worth | null;
  local_best: boolean;
  flags: RoadFlag[];
  pavement: PavementCondition | null;
  vehicle: VehicleKind | null;
  note: string;
  updated_at: string;
}

const LIMITS = [25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75];

const WORTHS: Worth[] = [2, 3, 4, 1];
const FLAGS = Object.keys(FLAG_LABEL) as RoadFlag[];

/** The most common answer to "how far would you go for it", with how many gave it. */
function worthLine(c: RoadCommunity): string | null {
  if (!c.worth_count) return null;
  const counts: [Worth, number][] = [[1, c.worth_skip], [2, c.worth_nearby], [3, c.worth_detour], [4, c.worth_trip]];
  const top = counts.reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] > a[0]) ? b : a));
  return `${WORTH_LABEL[top[0]]}, say ${top[1]} of ${c.worth_count}`;
}

function flagLines(c: RoadCommunity): string[] {
  const n: [RoadFlag, number][] = [
    ["gravel", c.flag_gravel], ["private", c.flag_private], ["closed", c.flag_closed], ["police", c.flag_police], ["paved", c.flag_paved ?? 0],
  ];
  return n.filter(([, k]) => k > 0).map(([f, k]) =>
    f === "paved" ? `Paved: ${k} ${k === 1 ? "member checked" : "members checked"}` : `${FLAG_LABEL[f]}: ${k} ${k === 1 ? "member says" : "members say"} so`);
}

function summaryLines(c: RoadCommunity): string[] {
  const out: string[] = [];
  const pav: [PavementCondition, number][] = [
    ["smooth", c.pavement_smooth], ["patchy", c.pavement_patchy], ["rough", c.pavement_rough], ["loose_gravel", c.pavement_loose_gravel],
  ];
  const pavTotal = pav.reduce((a, [, n]) => a + n, 0);
  if (pavTotal) {
    const top = pav.reduce((a, b) => (b[1] > a[1] ? b : a));
    out.push(`Pavement: mostly ${PAVEMENT_LABEL[top[0]].toLowerCase()} (${pavTotal} ${pavTotal === 1 ? "report" : "reports"})`);
  }
  const tr: [TrafficLevel, number][] = [["empty", c.traffic_empty], ["light", c.traffic_light], ["busy", c.traffic_busy]];
  const trTotal = tr.reduce((a, [, n]) => a + n, 0);
  if (trTotal) {
    const top = tr.reduce((a, b) => (b[1] > a[1] ? b : a));
    out.push(`Traffic: usually ${TRAFFIC_LABEL[top[0]].toLowerCase()}`);
  }
  if (c.drove_count) out.push(`${c.drove_count} ${c.drove_count === 1 ? "member has" : "members have"} done it`);
  const from = [
    c.by_car ? `${c.by_car} ${c.by_car === 1 ? "car" : "cars"}` : null,
    c.by_motorcycle ? `${c.by_motorcycle} ${c.by_motorcycle === 1 ? "motorcycle" : "motorcycles"}` : null,
  ].filter(Boolean);
  if (from.length) out.push(`Rated from ${from.join(" and ")}`);
  return out;
}

/** needsCheck: the road's surface needs a check (a bounty), so the form offers "Paved, I checked it" (11.78). */
export default function Community({ roadId, roadName, units, needsCheck = false, path = `/road/${roadId}` }: {
  roadId: string;
  roadName: string;
  units: string;
  needsCheck?: boolean;
  /** This road's own address, to come back to after signing in. */
  path?: string;
}) {
  const { ready, user, profile } = useAuth();
  const router = useRouter();
  // Just answered "How far would you go for it?" with one tap (15.3).
  const [thanks, setThanks] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [summary, setSummary] = useState<RoadCommunity | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [mine, setMine] = useState<RoadRating | null>(null);
  const [myLimit, setMyLimit] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  // Reviewers whose checks have held up (11.78).
  const [trusted, setTrusted] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    const [s, n] = await Promise.all([
      sb.from("road_community").select("*").eq("road_id", roadId).maybeSingle(),
      sb.rpc("road_reviews", { p_road: roadId, p_limit: 10 }),
    ]);
    if (s.error || n.error) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setSummary((s.data as RoadCommunity | null) ?? null);
    const ns = (n.data as unknown as Note[]) ?? [];
    setNotes(ns);
    const ids = [...new Set(ns.flatMap((x) => (x.user_id ? [x.user_id] : [])))];
    if (ids.length) {
      const { data: t } = await sb.rpc("trusted_checkers", { p_ids: ids });
      setTrusted(new Set(((t as string[] | null) ?? [])));
    }
    if (user) {
      const [r, l] = await Promise.all([
        sb.from("road_ratings").select("*").eq("road_id", roadId).eq("user_id", user.id).maybeSingle(),
        sb.from("speed_reports").select("posted_limit").eq("road_id", roadId).eq("user_id", user.id).maybeSingle(),
      ]);
      setMine((r.data as RoadRating | null) ?? null);
      setMyLimit((l.data as { posted_limit: number } | null)?.posted_limit ?? null);
    } else {
      setMine(null);
      setMyLimit(null);
    }
    setLoaded(true);
  }, [roadId, user]);

  useEffect(() => {
    setEditing(false);
    setLoaded(false);
    setThanks(false);
    if (ready) load();
  }, [ready, load]);

  /** One tap: save just how far you'd go for it, keeping the rest of your review. */
  const saveWorth = useCallback(async (worth: Worth, had: RoadRating | null) => {
    const sb = getSupabase();
    if (!sb) return;
    setQuickBusy(true);
    setQuickError(null);
    const { error } = had
      ? await sb.from("road_ratings").update({ worth }).eq("road_id", roadId).eq("user_id", had.user_id)
      : await sb.from("road_ratings").insert({ road_id: roadId, worth });
    setQuickBusy(false);
    if (error) return setQuickError("Couldn't save that. Check your connection and try again.");
    await load();
    setThanks(true);
  }, [roadId, load]);

  // Answered before signing in: save it now, once (15.1).
  useEffect(() => {
    if (!loaded || !user || !profile) return;
    const a = takeAction("worth", (x) => x.road === roadId);
    if (a) saveWorth(a.worth, mine);
  }, [loaded, user, profile, roadId, mine, saveWorth]);

  if (!accountsEnabled) return null;
  if (failed) return null; // Database not set up yet, or offline: the rest of the page still works.

  const lines = summary ? summaryLines(summary) : [];
  const worth = summary ? worthLine(summary) : null;
  const flags = summary ? flagLines(summary) : [];
  const member = Boolean(user && profile);
  const hasReviews = Boolean(summary && summary.ratings > 0);
  // Guests don't see an empty "No reviews yet" (15.4): just the question.
  const heading = hasReviews || member ? "From members" : "Been on it?";

  function quickTap(worth: Worth) {
    if (member) return saveWorth(worth, mine);
    rememberAction({ kind: "worth", road: roadId, name: roadName.slice(0, 80) || "this road", worth }, path);
    router.push(user ? "/me" : "/signin");
  }
  const quick = loaded && !mine && !editing && (
    <div className="quick-worth">
      <p id={`worth-q-${roadId}`}><b>{heading === "Been on it?" ? "How far would you go for it?" : "Been on it? How far would you go for it?"}</b></p>
      <div className="seg worth" role="group" aria-labelledby={`worth-q-${roadId}`}>
        {WORTHS.map((v) => (
          <button key={v} type="button" disabled={quickBusy} onClick={() => quickTap(v)}>{WORTH_LABEL[v]}</button>
        ))}
      </div>
      {!member && <p className="fine">One tap. You&apos;ll sign in to save it.</p>}
      {quickError && <p className="hint warn" role="alert">{quickError}</p>}
    </div>
  );

  return (
    <section className="community" aria-label="Member ratings">
      <h2>{heading}</h2>
      {!loaded ? (
        <p className="fine">Loading ratings...</p>
      ) : hasReviews && summary ? (
        <div className="community-summary">
          {worth && <p className="fun-line"><b>{worth}</b></p>}
          {summary.local_best > 0 && (
            <p className="chip">
              <span className="pill-text">One of the best around here, say {summary.local_best} {summary.local_best === 1 ? "member" : "members"}</span>
            </p>
          )}
          {flags.map((f) => <p key={f} className="chip warn"><span className="pill-text">{f}</span></p>)}
          {summary.pavement_loose_gravel > 0 && (
            <p className="chip warn">
              <span className="pill-text">
                {summary.pavement_loose_gravel} {summary.pavement_loose_gravel === 1 ? "member reports" : "members report"} loose gravel on the surface
              </span>
            </p>
          )}
          {lines.map((l) => <p key={l}>{l}</p>)}
        </div>
      ) : member ? (
        <p className="fine">No reviews yet. Be the first.</p>
      ) : null}
      {summary?.reported_limit && (
        <p>Members report a posted limit of <b>{summary.reported_limit} {units}</b> ({summary.reported_limit_count} reports).</p>
      )}

      {quick}
      {thanks && !editing && (
        <p className="hint" role="status">Thanks, that&apos;s saved. Add pavement, traffic, or a note if you like.</p>
      )}
      {!member ? null : editing ? (
        <RateForm
          roadId={roadId}
          units={units}
          mine={mine}
          myLimit={myLimit}
          needsCheck={needsCheck}
          onDone={async () => { setEditing(false); await load(); }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <button type="button" className={mine || myLimit ? "button" : "link"} onClick={() => { setThanks(false); setEditing(true); }}>
          {thanks ? "Add more" : mine || myLimit ? "Edit your review" : "Write a full review"}
        </button>
      )}

      {notes.length > 0 && (
        <ul className="notes">
          {notes.map((n, i) => (
            <li key={i}>
              <p>{n.note}</p>
              <p className="fine">
                {n.username ? <Link href={`/u/${n.username}`}>{n.display_name}</Link> : "A member"}
                {n.user_id && trusted.has(n.user_id) && <span className="trusted-badge" title="Their road checks have held up">Trusted checker</span>}
                {n.vehicle ? `, ${n.vehicle === "car" ? "car" : "motorcycle"}` : ""}
                {n.worth ? `, ${WORTH_LABEL[n.worth].toLowerCase()}` : ""}
                {n.local_best ? ", one of the best around here" : ""}
                {n.flags?.length ? `, flagged: ${n.flags.map((f) => FLAG_LABEL[f].toLowerCase()).join(", ")}` : ""}
                {n.pavement ? `, ${PAVEMENT_LABEL[n.pavement].toLowerCase()}` : ""}
                {` · ${new Date(n.updated_at).toLocaleDateString()}`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RateForm({ roadId, units, mine, myLimit, needsCheck, onDone, onCancel }: {
  roadId: string;
  needsCheck: boolean;
  units: string;
  mine: RoadRating | null;
  myLimit: number | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [worth, setWorth] = useState<Worth | null>(mine?.worth ?? null);
  const [localBest, setLocalBest] = useState(mine?.local_best ?? false);
  const [flags, setFlags] = useState<RoadFlag[]>(mine?.flags ?? []);
  const [pavement, setPavement] = useState<PavementCondition | null>(mine?.pavement ?? null);
  const [traffic, setTraffic] = useState<TrafficLevel | null>(mine?.traffic ?? null);
  const [vehicle, setVehicle] = useState<VehicleKind | null>(mine?.vehicle ?? null);
  const [drove, setDrove] = useState(mine?.drove_it ?? false);
  const [note, setNote] = useState(mine?.note ?? "");
  const [limit, setLimit] = useState<number | null>(myLimit);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const says = worth !== null || localBest || flags.length > 0 || pavement !== null || traffic !== null || drove || note.trim() !== "";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    setError(null);
    const row = { worth, local_best: localBest, flags, pavement, traffic, vehicle, drove_it: drove, note: note.trim() || null };
    let err = null;
    if (says) {
      const res = mine
        ? await sb.from("road_ratings").update(row).eq("road_id", roadId).eq("user_id", mine.user_id)
        : await sb.from("road_ratings").insert({ road_id: roadId, ...row });
      err = res.error;
    } else if (mine) {
      err = (await sb.from("road_ratings").delete().eq("road_id", roadId).eq("user_id", mine.user_id)).error;
    }
    if (!err) {
      const { data: auth } = await sb.auth.getUser();
      const uid = auth.user?.id;
      if (limit === null && myLimit !== null && uid) {
        err = (await sb.from("speed_reports").delete().eq("road_id", roadId).eq("user_id", uid)).error;
      } else if (limit !== null && myLimit !== null && uid) {
        err = (await sb.from("speed_reports").update({ posted_limit: limit, reported_at: new Date().toISOString() })
          .eq("road_id", roadId).eq("user_id", uid)).error;
      } else if (limit !== null) {
        err = (await sb.from("speed_reports").insert({ road_id: roadId, posted_limit: limit })).error;
      }
    }
    setBusy(false);
    if (err) setError("Couldn't save. Check your connection and try again.");
    else onDone();
  }

  return (
    <form onSubmit={save} className="form rate">
      <p className="fine">Every part is optional. A review can be just a flag, or just a note.</p>
      <fieldset>
        <legend>How far would you go for it?</legend>
        <div className="seg worth">
          {WORTHS.map((v) => (
            <button key={v} type="button" aria-pressed={worth === v} onClick={() => setWorth(worth === v ? null : v)}>
              {WORTH_LABEL[v]}
            </button>
          ))}
        </div>
        {worth && <span className="fine">{WORTH_HINT[worth]}.</span>}
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={localBest} onChange={(e) => setLocalBest(e.target.checked)} />
        <span>One of the best roads around here</span>
      </label>
      <fieldset>
        <legend>Pavement</legend>
        <div className="seg">
          {(Object.keys(PAVEMENT_LABEL) as PavementCondition[]).map((k) => (
            <button key={k} type="button" aria-pressed={pavement === k} onClick={() => setPavement(pavement === k ? null : k)}>
              {PAVEMENT_LABEL[k]}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Traffic</legend>
        <div className="seg">
          {(Object.keys(TRAFFIC_LABEL) as TrafficLevel[]).map((k) => (
            <button key={k} type="button" aria-pressed={traffic === k} onClick={() => setTraffic(traffic === k ? null : k)}>
              {TRAFFIC_LABEL[k]}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>You were in a</legend>
        <div className="seg">
          {(["car", "motorcycle"] as VehicleKind[]).map((k) => (
            <button key={k} type="button" aria-pressed={vehicle === k} onClick={() => setVehicle(vehicle === k ? null : k)}>
              {k === "car" ? "Car" : "Motorcycle"}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Anything to flag?</legend>
        {/* More than one can be on, so each that is shows a check mark. */}
        <div className="seg many">
          {FLAGS.filter((f) => f !== "paved" || needsCheck || flags.includes("paved")).map((f) => (
            <button key={f} type="button" aria-pressed={flags.includes(f)}
              onClick={() => setFlags(flags.includes(f) ? flags.filter((x) => x !== f) : [...flags, f])}>
              {FLAG_LABEL[f]}
            </button>
          ))}
        </div>
        <span className="fine">
          When three members flag the same thing (or say the pavement is poor), the road gets a check. If the site admin
          confirms it, the road moves lists and everyone who flagged it earns rep. Wrong flags cost rep, so only flag what
          you saw.
        </span>
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={drove} onChange={(e) => setDrove(e.target.checked)} />
        <span>I&apos;ve done it</span>
      </label>
      <label>
        <span>Posted speed limit you saw (optional)</span>
        <select value={limit ?? ""} onChange={(e) => setLimit(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Not sure</option>
          {LIMITS.map((v) => <option key={v} value={v}>{v} {units}</option>)}
        </select>
      </label>
      <label>
        <span>Note (optional): best direction, rough spots, where to stop</span>
        <textarea maxLength={500} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="row">
        <button type="submit" className="button" disabled={busy}>{busy ? "Saving..." : says || limit !== null ? "Save" : "Remove my review"}</button>
        <button type="button" className="button ghost" onClick={onCancel}>Cancel</button>
      </div>
      {error && <p className="hint warn" role="alert">{error}</p>}
    </form>
  );
}
