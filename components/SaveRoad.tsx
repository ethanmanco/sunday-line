"use client";

import { SaveIcon } from "./ActionIcons";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "./AuthProvider";
import { useMapShell } from "@/lib/mapShell";
import { encodePolyline, groupColor, MINE_COLOR, ownerCss, ROAD_REGION, simplifyLine } from "@/lib/spots";
import { dbSays } from "@/lib/dbErrors";
import { myGroups } from "@/lib/groups";
import { getSupabase, type Group } from "@/lib/supabase";
import { rememberAction, takeAction } from "@/lib/pendingAction";
import { addToRoute, inRoute, MAX_STOPS, removeFromRoute } from "@/lib/dayRoute";
import type { RoadOnMap } from "@/lib/roadData";
import { roadPath } from "@/lib/addedRoads";

/**
 * "Save" on a road's page (11.48): save the whole road to your spots, or to one
 * of your groups. One spot per road: saving to a group again reuses it. Trim it
 * to a stretch later with Edit in Your spots. The day route is a plan for one
 * day, not a save, so the menu keeps the two apart (plan 72).
 */
export default function SaveRoad({ road }: { road: RoadOnMap }) {
  const { user, profile } = useAuth();
  const shell = useMapShell();
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]);
  const [spotId, setSpotId] = useState<string | null>(null);
  const [inGroups, setInGroups] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // The check below has answered, so a Save tapped before signing in can happen (15.1).
  const [checked, setChecked] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [routed, setRouted] = useState(false);
  useEffect(() => {
    const update = () => setRouted(inRoute(road.id));
    update();
    window.addEventListener("sl-route", update);
    return () => window.removeEventListener("sl-route", update);
  }, [road.id]);
  function toggleRoute() {
    if (routed) removeFromRoute(road.id);
    setNote(routed ? "Off your day route." : addToRoute(road) ? "On your day route." : `A day route holds ${MAX_STOPS} roads.`);
    setOpen(false);
  }

  // Is it saved already, and in which groups?
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !user) return;
    let live = true;
    setChecked(false);
    (async () => {
      const [{ data: s }, mine] = await Promise.all([
        sb.from("spots").select("id, links:spot_groups(group_id)").eq("owner_id", user.id)
          // The one you added yourself is in your spots already (plan 134).
          .or(`road_id.eq.${road.id}${road.added ? `,id.eq.${road.added.spot}` : ""}`).limit(1).maybeSingle(),
        myGroups(sb, user.id),
      ]);
      if (!live) return;
      const found = s as { id: string; links: { group_id: string }[] } | null;
      setSpotId(found?.id ?? null);
      setInGroups(found?.links.map((l) => l.group_id) ?? []);
      setGroups(mine ?? []);
      setChecked(true);
    })();
    return () => {
      live = false;
    };
  }, [user, road.id, road.added]);

  // The note says what happened, then gets out of the way.
  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(null), 4000);
    return () => window.clearTimeout(t);
  }, [note]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // Tapped Save before signing in: save it now, once (15.1).
  useEffect(() => {
    if (!checked || !profile || !takeAction("save", (a) => a.road === road.id)) return;
    if (spotId) setNote("Already in your spots.");
    else save(null);
    // Runs once the check is done; save reads the latest state itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked, profile]);

  async function ensureSpot(): Promise<string | null> {
    if (spotId) return spotId;
    const sb = getSupabase();
    if (!sb) return null;
    const start = road.coords[0];
    const { data, error } = await sb
      .from("spots")
      .insert({
        kind: "road", category: null, name: road.name.slice(0, 60), lat: start[1], lng: start[0],
        road_id: road.id, road_region: ROAD_REGION, start_frac: null, end_frac: null,
        line: encodePolyline(simplifyLine(road.coords)), show_on_profile: false,
      })
      .select("id")
      .single();
    if (error || !data) return null;
    setSpotId((data as { id: string }).id);
    return (data as { id: string }).id;
  }

  async function save(groupId: string | null) {
    setBusy(true);
    setNote(null);
    const id = await ensureSpot();
    if (!id) {
      setBusy(false);
      return setNote("Couldn't save it. Try again.");
    }
    if (groupId) {
      const { data, error } = (await getSupabase()?.rpc("add_spot_to_group", { p_spot: id, p_group: groupId })) ?? {};
      const g = groups.find((x) => x.id === groupId);
      if (error) {
        setNote(dbSays(error, "privateGroup") ? "It's in a private group, so it can't go in a public one." : "Couldn't add it to the group.");
      } else {
        setInGroups((xs) => [...new Set([...xs, groupId])]);
        setNote(data === "accepted" ? `Saved to ${g?.name}.` : `Suggested to ${g?.name}. A manager will accept it.`);
      }
    } else {
      setNote("Saved to your spots.");
    }
    setBusy(false);
    setOpen(false);
    shell?.reloadSpots?.();
  }

  if (!user || !profile) {
    return (
      <Link
        href={user ? "/me" : "/signin"}
        className="share save-road act"
        onClick={() => rememberAction({ kind: "save", road: road.id, name: road.name.slice(0, 80) || "this road" }, roadPath(road))}
      >
        <SaveIcon />
        <span>Save</span>
      </Link>
    );
  }

  return (
    <div className="save-road-box" ref={box}>
      <button type="button" className="share save-road act" aria-expanded={open} disabled={busy} onClick={() => setOpen(!open)}>
        <SaveIcon filled={!!spotId} />
        <span>{spotId ? "Saved" : "Save"}</span>
      </button>
      {open && (
        <ul className="save-menu" role="menu" aria-label="Save this road">
          <li role="none" className="save-head">Save to</li>
          <li role="none">
            <button type="button" role="menuitem" disabled={busy || !!spotId} onClick={() => save(null)}>
              <span className="dot" style={{ background: ownerCss(MINE_COLOR) }} aria-hidden="true" />
              Your spots{spotId ? " (saved)" : ""}
            </button>
          </li>
          {groups.map((g) => (
            <li key={g.id} role="none">
              <button type="button" role="menuitem" disabled={busy || inGroups.includes(g.id)} onClick={() => save(g.id)}>
                <span className="dot" style={{ background: ownerCss(groupColor(g.color)) }} aria-hidden="true" />
                {g.name}{inGroups.includes(g.id) ? " (saved)" : ""}
              </button>
            </li>
          ))}
          {!road.light && (
            <>
              <li role="none" className="save-head">Plan a drive</li>
              <li role="none">
                <button type="button" role="menuitem" onClick={toggleRoute}>
                  <span className="dot route-dot" aria-hidden="true" />
                  {routed ? "Take off day route" : "Day route"}
                </button>
              </li>
            </>
          )}
        </ul>
      )}
      {note && <span className="save-note" role="status">{note}</span>}
    </div>
  );
}
