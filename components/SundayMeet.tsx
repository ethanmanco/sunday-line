"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { RouteStop } from "@/lib/dayRoute";
import { browserTimeZone, routePayload } from "@/lib/events";
import { can, myGroups } from "@/lib/groups";
import { getSupabase } from "@/lib/supabase";
import { meetStart } from "@/lib/sundayLine";

interface MeetGroup {
  id: string;
  name: string;
}

const madeKey = (sunday: string, area: string, group: string) => `sl-meet-${sunday}-${area}-${group}`;

/**
 * One tap from "I'm in" to a meet (13.11): an event in one of your groups,
 * on this Sunday, with the line's roads as its route. The meeting spot and
 * the time are set on the event after, so the line's page never shows where
 * anyone meets. Only groups where you can plan events are offered.
 */
export default function SundayMeet({ sunday, area, place, stops, userId }: {
  sunday: string;
  area: string;
  place: string | null;
  stops: RouteStop[];
  userId: string;
}) {
  const router = useRouter();
  const [groups, setGroups] = useState<MeetGroup[] | null>(null);
  const [made, setMade] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    myGroups(sb, userId).then((mine) => {
      // Groups where you can make meets.
      const list: MeetGroup[] = (mine ?? [])
        .filter((g) => can(g, "events"))
        .map((g) => ({ id: g.id, name: g.name }))
        .sort((a, b) => a.name.localeCompare(b.name));
      setGroups(list);
      const seen: Record<string, string> = {};
      for (const g of list) {
        try {
          const id = localStorage.getItem(madeKey(sunday, area, g.id));
          if (id) seen[g.id] = id;
        } catch {
          // No storage: the button just shows again.
        }
      }
      setMade(seen);
    });
  }, [userId, sunday, area]);

  async function make(g: MeetGroup) {
    const sb = getSupabase();
    if (!sb) return;
    setBusy(g.id);
    setError(null);
    const title = `Sunday line${place ? ` near ${place}` : ""}`.slice(0, 80);
    const link = `${window.location.origin}/sunday?area=${area}`;
    const { data, error: e } = await sb.from("events").insert({
      group_id: g.id,
      title,
      description: `This week's Sunday line: ${link}`,
      starts_at: meetStart(sunday).toISOString(),
      timezone: browserTimeZone(),
      location_release_minutes: null,
      announce_on_create: true,
      remind_before_minutes: 1440,
      remind_day_of: true,
    }).select("id").single();
    if (e || !data) {
      setBusy(null);
      setError("Couldn't make the meet. Try again in a moment.");
      return;
    }
    const id = (data as { id: string }).id;
    const route = () => sb.rpc("set_event_route", { p_event: id, p_roads: routePayload(stops) });
    const { error: noRoute } = await route().then((r) => (r.error ? route() : r));
    if (noRoute) {
      // The meet is announced already: take it back rather than leave one with no roads.
      const { error: kept } = await sb.from("events").delete().eq("id", id);
      setBusy(null);
      setError(kept ? `The meet is in ${g.name}, but without its roads. Open it there to add them.` : "Couldn't make the meet. Try again in a moment.");
      return;
    }
    try {
      localStorage.setItem(madeKey(sunday, area, g.id), id);
    } catch {
      // Fine without it.
    }
    router.push(`/e/${id}`);
  }

  if (!groups) return null;
  if (!groups.length) {
    return (
      <div className="plan-row">
        <p><b>Drive it together</b><span className="fine">Start a group to plan a meet from the line in one tap.</span></p>
        <Link href="/groups" className="button ghost">Groups</Link>
      </div>
    );
  }
  const one = groups.length === 1 ? groups[0] : null;
  const act = (g: MeetGroup, make_: string, see: string) => made[g.id] ? (
    <Link key={g.id} href={`/e/${made[g.id]}`} className="button ghost">{see}</Link>
  ) : (
    <button key={g.id} type="button" className="button ghost" disabled={busy !== null} onClick={() => make(g)}>
      {busy === g.id ? "Making it..." : make_}
    </button>
  );
  return (
    <div className="plan-row">
      <p>
        <b>{one && made[one.id] ? "Your meet is set" : "Make it a meet"}</b>
        <span className="fine">
          {one && made[one.id] ? `It's in ${one.name}.` : `${one ? `In ${one.name}, with` : "Pick a group. It gets"} these roads as the route. You set the spot and time next.`}
        </span>
      </p>
      {one ? act(one, "Make it", "See it") : <div className="row">{groups.map((g) => act(g, g.name, `See it in ${g.name}`))}</div>}
      {error && <p className="hint warn" role="alert">{error}</p>}
    </div>
  );
}
