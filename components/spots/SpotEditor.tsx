"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { decodePolyline } from "@/lib/polyline";
import { dbSays } from "@/lib/dbErrors";
import { getSupabase, type Database } from "@/lib/supabase";
import {
  CATEGORY_LABEL, encodePolyline, lineMiles, loadRoads, ROAD_REGION, simplifyLine, sliceLine,
  type Spot, type SpotCategory, type SpotKind,
} from "@/lib/spots";
import type { RoadExtender, TracedRoad } from "@/lib/traceRoad";
import { useMapShell } from "@/lib/mapShell";
import { stretchKey } from "@/lib/spotPicks";
import { useAuth } from "@/components/AuthProvider";
import type { LoadedRoad } from "@/lib/types";

const SpotMap = dynamic(() => import("./SpotMap"), { ssr: false, loading: () => <div className="spot-map map-loading" /> });

type LL = [number, number];

/** Which way each end of a line lies, by compass: ["south", "north"] for a road running south to north. */
function endWords(line: LL[]): [string, string] {
  const a = line[0];
  const b = line[line.length - 1];
  const dx = (b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180);
  const dy = b[1] - a[1];
  if (Math.abs(dy) >= Math.abs(dx)) return dy >= 0 ? ["south", "north"] : ["north", "south"];
  return dx >= 0 ? ["west", "east"] : ["east", "west"];
}
/** Where a road spot's line comes from. */
type RoadSource =
  | { from: "suggested"; id: string }
  | { from: "traced"; name: string | null; coords: LL[] }
  | null;

/**
 * Add or edit a spot: a place, or a road. Roads can be one of our suggested
 * roads, any other road on the map (traced from the base map), or drawn by
 * tapping points. Suggested and traced roads can be trimmed with a start and end.
 */
export default function SpotEditor({ groupId = null, spot = null, groupName, inPrivateGroup = false, initialKind, initialBbox, onSaved, onCancel }: {
  groupId?: string | null;
  spot?: Spot | null;
  groupName?: string;
  /** The spot is (or is going into) a private group, so it can't show on a profile. */
  inPrivateGroup?: boolean;
  /** Start as a place or a road (from the map's add button). */
  initialKind?: SpotKind;
  /** Start the map here (the view the person was looking at). */
  initialBbox?: [number, number, number, number] | null;
  onSaved: (id: string) => void;
  onCancel: () => void;
}) {
  const custom = spot?.kind === "road" && !spot.road_id && spot.line ? decodePolyline(spot.line) : null;
  const [kind, setKind] = useState<SpotKind>(spot?.kind ?? initialKind ?? "point");
  const [drawing, setDrawing] = useState(!!custom);
  const [category, setCategory] = useState<SpotCategory>(spot?.category ?? "meetup");
  const [name, setName] = useState(spot?.name ?? "");
  const [description, setDescription] = useState(spot?.description ?? "");
  const [pin, setPin] = useState<LL | null>(spot?.kind === "point" ? [spot.lng, spot.lat] : null);
  const [source, setSource] = useState<RoadSource>(spot?.road_id ? { from: "suggested", id: spot.road_id } : null);
  const [points, setPoints] = useState<LL[]>(custom ?? []);
  const [whole, setWhole] = useState(spot ? spot.start_frac === null && spot.end_frac === null : true);
  const [start, setStart] = useState(Math.round((spot?.start_frac ?? 0) * 100));
  const [end, setEnd] = useState(Math.round((spot?.end_frac ?? 1) * 100));
  const [onProfile, setOnProfile] = useState(spot?.show_on_profile ?? false);
  const [data, setData] = useState<{ bbox: [number, number, number, number]; roads: LoadedRoad[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fitKey, setFitKey] = useState("start");
  const [extending, setExtending] = useState<"start" | "end" | null>(null);
  const [extendNote, setExtendNote] = useState<string | null>(null);
  /** Filled by the editor's own map (off the shared map) to make a road longer. */
  const localExtend = useRef<RoadExtender | null>(null);
  // On the shared map (home, profiles, groups), the editor drives that map
  // instead of drawing its own.
  const shell = useMapShell();
  const { user } = useAuth();

  useEffect(() => {
    if (shell?.region && shell.roads.length) {
      setData({ bbox: shell.region.bbox, roads: shell.roads });
      return;
    }
    loadRoads().then(setData).catch(() => setError("The road map didn't load. Check your connection."));
  }, [shell?.region, shell?.roads]);

  const suggested = useMemo(
    () => (source?.from === "suggested" ? data?.roads.find((r) => r.id === source.id) ?? null : null),
    [data, source],
  );
  /** The full line of the chosen road, before trimming. */
  const baseLine: LL[] | null = suggested ? suggested.coords : source?.from === "traced" ? source.coords : null;
  const roadName = suggested ? suggested.name : source?.from === "traced" ? source.name : null;

  // Has the person changed the road itself (not just the name or notes)? Saving an unchanged road
  // keeps its stored line exactly, so an on-request score survives (a new line clears it, 11.27).
  const geometryKey = JSON.stringify([kind, drawing, kind === "point" ? pin : null, points, source, whole, start, end]);
  const initialGeometry = useRef(geometryKey);
  const roadChanged = !!spot && geometryKey !== initialGeometry.current;
  const [hadScore, setHadScore] = useState(false);
  useEffect(() => {
    if (spot?.kind !== "road") return;
    getSupabase()?.from("road_scores").select("status").eq("spot_id", spot.id).maybeSingle()
      .then(({ data }) => setHadScore(!!data && data.status !== "failed"));
  }, [spot?.id, spot?.kind]);

  const segment = useMemo((): LL[] | null => {
    if (kind !== "road") return null;
    if (drawing) return points.length > 1 ? points : null;
    if (!baseLine) return null;
    return whole ? baseLine : sliceLine(baseLine, start / 100, end / 100);
  }, [kind, drawing, points, baseLine, whole, start, end]);

  const mapModeNow = kind === "point" ? "point" : drawing ? "draw" : "road";
  const shownPin = kind === "point" ? pin : null;
  const shownVertices = useMemo(() => (drawing ? points : []), [drawing, points]);
  const selectedRoadId = source?.from === "suggested" ? source.id : null;
  const setPickFn = shell?.setPick;
  useEffect(() => {
    if (!setPickFn) return;
    setPickFn(
      { mode: mapModeNow, pin: shownPin, segment, vertices: shownVertices, selectedRoadId },
      {
        onPickPoint: (ll) => (drawing ? setPoints((p) => (p.length < 500 ? [...p, ll] : p)) : setPin(ll)),
        onPickRoad: (id) => pickSuggestedRef.current(id),
        onTraceRoad: (t) => pickTracedRef.current(t),
      },
    );
    // Only when what the map shows changes (setPick itself never changes).
  }, [setPickFn, mapModeNow, shownPin, segment, shownVertices, selectedRoadId, drawing]);
  useEffect(() => () => setPickFn?.(null), [setPickFn]);
  // Zoom the shared map to a chosen road.
  useEffect(() => {
    if (!shell || !fitKey.startsWith("road-") || !segment || segment.length < 2) return;
    const xs = segment.map((c) => c[0]);
    const ys = segment.map((c) => c[1]);
    shell.fitTo([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
    // Only when a new road is chosen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  function chooseLine(next: RoadSource, newName: string | null) {
    const oldName = roadName;
    setSource(next);
    setExtendNote(null);
    setWhole(true);
    setStart(0);
    setEnd(100);
    setError(null);
    if (newName && (!name.trim() || name === oldName)) setName(newName.slice(0, 60));
    // Zoom to the chosen road so its start and end are easy to set.
    setFitKey(`road-${Date.now()}`);
  }

  function pickSuggested(id: string) {
    const r = data?.roads.find((x) => x.id === id);
    chooseLine({ from: "suggested", id }, r?.name ?? null);
  }

  function pickTraced(t: TracedRoad) {
    chooseLine({ from: "traced", name: t.name, coords: t.coords }, t.name);
  }

  /**
   * Make the road longer past its start or end, following the base map (11.36).
   * Works from what's shown now (trimmed or not); the result becomes a traced road.
   */
  async function extend(atEnd: boolean) {
    const line = segment;
    const fn = shell ? shell.extendRoad : localExtend.current;
    if (!line || line.length < 2 || !fn || extending) return;
    const which = atEnd ? "end" : "start";
    const word = endWords(line)[atEnd ? 1 : 0];
    setExtending(which);
    setExtendNote(null);
    try {
      const res = await fn(line, atEnd);
      if (!res) {
        setExtendNote(`The map shows no more of this road past the ${word} end. Zoom out and try again, or use Draw a road.`);
        return;
      }
      const added = lineMiles(res.coords) - lineMiles(line);
      setSource({ from: "traced", name: roadName ?? res.name, coords: res.coords });
      setWhole(true);
      setStart(0);
      setEnd(100);
      setExtendNote(`Added ${added.toFixed(1)} mi at the ${word} end. Tap again to keep going.`);
    } finally {
      setExtending(null);
    }
  }
  // The shared map calls these; keep them pointing at the latest state.
  const pickSuggestedRef = useRef(pickSuggested);
  const pickTracedRef = useRef(pickTraced);
  pickSuggestedRef.current = pickSuggested;
  pickTracedRef.current = pickTraced;

  function setMode(next: SpotKind, draw = false) {
    setKind(next);
    setDrawing(draw);
    setError(null);
    setFitKey(`k${Date.now()}`);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb) return;
    setError(null);
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 60) {
      setError("Names are 2 to 60 characters.");
      return;
    }
    let row: Database["public"]["Tables"]["spots"]["Update"];
    if (spot?.kind === "road" && kind === "road" && !roadChanged) {
      row = {}; // The road itself is unchanged: leave its line, and its score, as they are.
    } else if (kind === "point") {
      if (!pin) return setError("Tap the map to place the spot.");
      row = { kind, category, lat: pin[1], lng: pin[0], road_id: null, road_region: null, start_frac: null, end_frac: null, line: null };
    } else {
      if (!segment || segment.length < 2) {
        return setError(drawing ? "Tap at least two points along the road." : "Tap a road on the map.");
      }
      if (!drawing && !whole && end - start < 1) return setError("Move the end past the start.");
      const keepsId = !drawing && source?.from === "suggested";
      row = {
        kind,
        category: null,
        lat: segment[0][1],
        lng: segment[0][0],
        road_id: keepsId ? source.id : null,
        road_region: keepsId ? ROAD_REGION : null,
        start_frac: keepsId && !whole ? start / 100 : null,
        end_frac: keepsId && !whole ? end / 100 : null,
        line: encodePolyline(simplifyLine(segment)),
      };
    }
    row = { ...row, name: name.trim(), description: description.trim() || null, show_on_profile: onProfile && !inPrivateGroup };
    setBusy(true);
    // A road you've saved already, with nothing new said about it: the group gets that one, not a second copy (plan 72).
    if (!spot && groupId && user && row.road_id && row.name === roadName?.slice(0, 60) && !row.description) {
      const { data: had } = await sb.from("spots").select("id, kind, road_id, start_frac, end_frac, show_on_profile")
        .eq("owner_id", user.id).eq("road_id", row.road_id).order("created_at").limit(20);
      const key = stretchKey(row as Spot);
      const same = (had as Spot[] | null)?.find((s) => stretchKey(s) === key && (s.show_on_profile || !row.show_on_profile));
      if (same) {
        const link = await sb.rpc("add_spot_to_group", { p_spot: same.id, p_group: groupId });
        if (!link.error) {
          setBusy(false);
          return onSaved(same.id);
        }
        // It can't go in as it is (it's in a private group): a new one can.
      }
    }
    const res = spot
      ? await sb.from("spots").update(row).eq("id", spot.id).select("id").single()
      // A new spot always has its kind, place, and name set above.
      : await sb.from("spots").insert(row as Database["public"]["Tables"]["spots"]["Insert"]).select("id").single();
    // A new spot made from a group page goes into that group too (one spot, not a copy).
    if (!spot && groupId && !res.error) {
      const link = await sb.rpc("add_spot_to_group", { p_spot: (res.data as { id: string }).id, p_group: groupId });
      if (link.error) {
        setBusy(false);
        setError("Saved to your spots, but couldn't add it to the group. Try again from Your spots.");
        return;
      }
    }
    setBusy(false);
    if (res.error) {
      setError(
        dbSays(res.error, "limit") ? "That's the limit of 500 spots."
          : dbSays(res.error, "spotLine") ? "That road is too long to save. Trim it or draw a shorter stretch."
            : res.error.code === "42501" ? "Couldn't save: you can only edit your own spots."
              : dbSays(res.error, "spotNotes") ? "Notes are up to 500 characters."
                : "Couldn't save. Check your connection and try again.",
      );
      return;
    }
    onSaved((res.data as { id: string }).id);
  }

  const mapMode = kind === "point" ? "point" : drawing ? "draw" : "road";
  let hint: string;
  if (kind === "point") hint = pin ? "Pin placed. Tap again to move it." : "Tap the map where the spot is.";
  else if (drawing) {
    hint = points.length === 0
      ? "Tap along the road, start to end. Zoom in for curves; each tap adds a point."
      : `${points.length} ${points.length === 1 ? "point" : "points"}, ${lineMiles(points).toFixed(1)} mi. Keep tapping, or save.`;
  } else if (baseLine) {
    hint = `${roadName ?? "Unnamed road"}: ${lineMiles(segment ?? baseLine).toFixed(1)} mi selected.${source?.from === "suggested" ? " (a suggested road)" : ""} Tap another road to switch.`;
  } else hint = "Zoom in, then tap any road. The colored lines are scored roads, but any road on the map works.";

  return (
    <form onSubmit={save} className="form spot-editor">
      <h3>{spot ? "Edit spot" : groupName ? `Add a spot to ${groupName}` : "Add a spot"}</h3>
      <fieldset>
        <legend>What is it</legend>
        <div className="seg">
          <button type="button" aria-pressed={kind === "point"} onClick={() => setMode("point")}>A place</button>
          <button type="button" aria-pressed={kind === "road" && !drawing} onClick={() => setMode("road")}>A road</button>
          <button type="button" aria-pressed={kind === "road" && drawing} onClick={() => setMode("road", true)}>Draw a road</button>
        </div>
      </fieldset>
      {kind === "point" && (
        <fieldset>
          <legend>Kind of place</legend>
          <div className="seg">
            {(Object.keys(CATEGORY_LABEL) as SpotCategory[]).map((c) => (
              <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}>{CATEGORY_LABEL[c]}</button>
            ))}
          </div>
        </fieldset>
      )}

      <p className="fine map-hint" aria-live="polite">{hint}</p>
      {shell ? null : data ? (
        <SpotMap
          spots={[]}
          fallbackBbox={initialBbox ?? data.bbox}
          mode={mapMode}
          roads={data.roads}
          selectedRoadId={source?.from === "suggested" ? source.id : null}
          segment={segment}
          vertices={drawing ? points : []}
          pin={kind === "point" ? pin : null}
          fitKey={fitKey}
          className="editor"
          onPickPoint={(ll) => (drawing ? setPoints((p) => (p.length < 500 ? [...p, ll] : p)) : setPin(ll))}
          onPickRoad={pickSuggested}
          onTraceRoad={pickTraced}
          extendRef={localExtend}
        />
      ) : (
        <div className="spot-map editor map-loading" />
      )}

      {kind === "road" && drawing && (
        <div className="row">
          <button type="button" className="button ghost small" disabled={!points.length} onClick={() => setPoints((p) => p.slice(0, -1))}>Undo last point</button>
          <button type="button" className="button ghost small" disabled={!points.length} onClick={() => setPoints([])}>Start over</button>
        </div>
      )}
      {kind === "road" && !drawing && baseLine && (
        <fieldset className="stretch">
          <label className="check">
            <input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} />
            <span>{source?.from === "traced" ? "All of it (as traced)" : "The whole road"}</span>
          </label>
          {!whole && (
            <>
              <label>
                <span>Start: {start}% along</span>
                <input type="range" min={0} max={99} value={start} onChange={(e) => setStart(Math.min(Number(e.target.value), end - 1))} />
              </label>
              <label>
                <span>End: {end}% along</span>
                <input type="range" min={1} max={100} value={end} onChange={(e) => setEnd(Math.max(Number(e.target.value), start + 1))} />
              </label>
            </>
          )}
          <div className="row extend-road">
            <button type="button" className="button ghost small" disabled={!!extending} onClick={() => extend(false)}>
              {extending === "start" ? "Looking..." : `Longer at the ${endWords(segment ?? baseLine)[0]} end`}
            </button>
            <button type="button" className="button ghost small" disabled={!!extending} onClick={() => extend(true)}>
              {extending === "end" ? "Looking..." : `Longer at the ${endWords(segment ?? baseLine)[1]} end`}
            </button>
          </div>
          {extendNote && <span className="fine" role="status">{extendNote}</span>}
          {source?.from === "suggested" && (
            <span className="fine">Making a suggested road longer turns it into your own road; its scores stay with the original.</span>
          )}
          {source?.from === "traced" && !extendNote && (
            <span className="fine">
              Traced from the map as far as it&apos;s loaded. Use the Longer buttons to follow it farther, or Draw a road.
            </span>
          )}
        </fieldset>
      )}

      <label>
        <span>Name</span>
        <input required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)}
          placeholder={kind === "road" ? "Old Mooringsport Road" : "Sunday coffee lot"} />
      </label>
      <label>
        <span>Notes (optional)</span>
        <textarea maxLength={500} rows={2} value={description} onChange={(e) => setDescription(e.target.value)}
          placeholder={kind === "road" ? "Best direction, rough spots" : "Where to park, hours"} />
      </label>
      {hadScore && roadChanged && (
        <p className="hint warn" role="status">
          You changed the road, so its score will be cleared when you save. Score it again afterward.
        </p>
      )}
      {!inPrivateGroup && (
        <label className="check">
          <input type="checkbox" checked={onProfile} onChange={(e) => setOnProfile(e.target.checked)} />
          <span>Show on my profile (when your profile is set to show spots you pick)</span>
        </label>
      )}
      {groupId && !spot && (
        <p className="fine">
          Group spots are seen by group members only. Group managers may need to accept it first.
          {inPrivateGroup && " It's a private group, so the spot stays off your profile."}
        </p>
      )}
      {inPrivateGroup && !(groupId && !spot) && <p className="fine">It&apos;s in a private group, so it stays off your profile.</p>}
      <div className="row">
        <button type="submit" className="button" disabled={busy}>{busy ? "Saving..." : "Save spot"}</button>
        <button type="button" className="button ghost" onClick={onCancel}>Cancel</button>
      </div>
      {error && <p className="hint warn" role="alert">{error}</p>}
    </form>
  );
}
