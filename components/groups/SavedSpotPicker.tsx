"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SpotMark } from "@/components/RoadList";
import { myGroups } from "@/lib/groups";
import { decodePolyline } from "@/lib/polyline";
import { addSpotsToGroup, BLOCK_TEXT, MAX_PICKS, MY_SPOT_COLUMNS, pickMessage, pickRows, type MySpot } from "@/lib/spotPicks";
import { groupColor, lineMiles, MINE_COLOR, spotLabel, type Spot } from "@/lib/spots";
import { getSupabase, type Group } from "@/lib/supabase";

/** What the page's map shows while picking, and what a tap on one of them does. */
export interface PickOnMap { spots: Spot[]; onTap: (id: string) => void }

/** A search box once there are more than this many. */
const SEARCH_OVER = 8;

/**
 * Put roads and places you've already saved in a group (plan 72). They're on
 * the map while you pick: tap one there or in the list, and it turns the
 * group's color. The group gets the spot itself, not a copy.
 */
export default function SavedSpotPicker({ group, manager, myId, inGroup, onMap, onEmpty, onDone, onCancel }: {
  group: Group;
  manager: boolean;
  myId: string;
  /** Everything in the group or suggested to it. */
  inGroup: Spot[];
  /** Show these on the page's map (null: the group's own again). */
  onMap: (p: PickOnMap | null) => void;
  /** Nothing saved at all. */
  onEmpty: () => void;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const [mine, setMine] = useState<MySpot[] | null>(null);
  const [privateGroups, setPrivateGroups] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const max = manager ? MAX_PICKS.manager : MAX_PICKS.member;
  const empty = useRef(onEmpty);
  empty.current = onEmpty;

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    setFailed(false);
    const [s, g] = await Promise.all([
      sb.from("spots").select(MY_SPOT_COLUMNS).eq("owner_id", myId).order("created_at", { ascending: false }),
      myGroups(sb, myId),
    ]);
    if (s.error || !g) return setFailed(true);
    const list = ((s.data as unknown as MySpot[] | null) ?? []).map((x) => ({ ...x, links: x.links ?? [] }));
    setPrivateGroups(new Set(g.filter((x) => x.visibility === "private").map((x) => x.id)));
    setMine(list);
    if (!list.length) empty.current();
  }, [myId]);
  useEffect(() => {
    load();
  }, [load]);

  const rows = useMemo(() => (mine ? pickRows(mine, group, inGroup, privateGroups) : []), [mine, group, inGroup, privateGroups]);
  const free = useMemo(() => rows.filter((r) => !r.block).map((r) => r.spot), [rows]);
  const chosen = useMemo(() => picked.filter((id) => free.some((s) => s.id === id)), [picked, free]);

  const toggle = useCallback((id: string) => {
    setNote(null);
    setPicked((now) => (now.includes(id) ? now.filter((x) => x !== id) : now.length < max ? [...now, id] : now));
  }, [max]);

  // On the map: yours in teal, the picked ones in the group's color.
  const color = groupColor(group.color);
  useEffect(() => {
    if (!mine) return;
    const ok = new Set(free.map((s) => s.id));
    onMap({
      spots: free.map((s) => ({ ...s, colors: [picked.includes(s.id) ? color : MINE_COLOR] })),
      onTap: (id) => ok.has(id) && toggle(id),
    });
  }, [mine, free, picked, color, toggle, onMap]);
  useEffect(() => () => onMap(null), [onMap]);

  const term = q.trim().toLowerCase();
  const shown = term ? rows.filter((r) => r.spot.name.toLowerCase().includes(term)) : rows;
  const offProfile = group.visibility === "private" ? free.filter((s) => s.show_on_profile && picked.includes(s.id)).length : 0;

  async function add() {
    const sb = getSupabase();
    if (!sb || busy || !chosen.length) return;
    setBusy(true);
    setNote(null);
    const r = await addSpotsToGroup(sb, chosen, group.id);
    setBusy(false);
    const says = pickMessage(r, group.name);
    if (r.added.length || r.suggested.length) return onDone(says);
    setNote(says);
  }

  return (
    <div className="form spot-editor">
      <h3>{manager ? "Add" : "Suggest"} from your saved</h3>
      {failed ? (
        <p role="alert">Couldn&apos;t load your saved spots. Check your connection. <button type="button" className="link" onClick={load}>Try again</button></p>
      ) : !mine ? <p className="fine">Loading...</p> : !mine.length ? (
        <p className="fine">Nothing saved yet. Open any road, tap <b>Save</b>, and it&apos;s here to add to your groups.</p>
      ) : (
        <>
          <p className="fine">
            {free.length
              ? "Tap roads and places here or on the map. Picked ones turn the group's color."
              : "Everything you've saved is already here, or can't be added."}
          </p>
          {mine.length > SEARCH_OVER && (
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your saved" aria-label="Search your saved spots" enterKeyHint="search" />
          )}
          <ul className="pick-list" aria-label="Your saved spots">
            {shown.map(({ spot, block }) => {
              const on = chosen.includes(spot.id);
              const miles = spot.kind === "road" && spot.line ? `${lineMiles(decodePolyline(spot.line)).toFixed(1)} mi` : null;
              return (
                <li key={spot.id}>
                  <label className={`pick-row${on ? " on" : ""}${block ? " off" : ""}`}>
                    <input type="checkbox" checked={on} disabled={!!block || busy || (!on && chosen.length >= max)} onChange={() => toggle(spot.id)} />
                    <SpotMark spot={{ ...spot, colors: [on ? color : MINE_COLOR] }} scoreKey="overall" />
                    <span className="spot-top">
                      <b>{spot.name}</b>
                      <span className="fine">{block ? BLOCK_TEXT[block] : [spotLabel(spot), miles].filter(Boolean).join(" · ")}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {term && !shown.length && <p className="fine">None of your saved spots match.</p>}
          {offProfile > 0 && (
            <p className="hint">{offProfile === 1 ? "One of these shows" : `${offProfile} of these show`} on your profile. In a private group, {offProfile === 1 ? "it comes" : "they come"} off it.</p>
          )}
          {chosen.length >= max && <p className="fine">That&apos;s {max} at a time. Add these, then pick more.</p>}
        </>
      )}
      <div className="row pick-foot">
        {free.length > 0 && (
          <button type="button" className="button" disabled={busy || !chosen.length} onClick={add}>
            {busy ? "Adding..." : `${manager ? "Add" : "Suggest"}${chosen.length ? ` ${chosen.length}` : ""}`}
          </button>
        )}
        <button type="button" className="button ghost" onClick={onCancel}>Cancel</button>
      </div>
      {note && <p className="hint warn" role="alert">{note}</p>}
    </div>
  );
}
