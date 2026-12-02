"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { RouteStop } from "@/lib/dayRoute";
import { browserTimeZone, routePayload } from "@/lib/events";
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
    sb.from("group_members").select("role, permissions, group:groups!inner(id, name)").eq("user_id", userId).then(({ data }) => {
      const rows = (data ?? []) as unknown as { role: string; permissions: string[]; group: MeetGroup }[];
      const list = rows
        .filter((r) => r.role === "organizer" || (r.role === "moderator" && r.permissions.includes("events")))
        .map((r) => r.group)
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
      description: `This week's Sunday line: ${link}\nSet the meeting spot and time before people plan around it.`,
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
    await sb.rpc("set_event_route", { p_event: id, p_roads: routePayload(stops) });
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
      <p className="fine">
        Want to drive it together? <Link href="/groups">Start a group</Link> to plan a meet from the line in one tap.
      </p>
    );
  }
  return (
    <div className="sunday-meet">
      <p className="fine">Make it a meet: an event in your group with these roads as the route. You set the spot and time next.</p>
      <p className="row">
        {groups.map((g) => made[g.id] ? (
          <Link key={g.id} href={`/e/${made[g.id]}`} className="button ghost">See the meet in {g.name}</Link>
        ) : (
          <button key={g.id} type="button" className="button ghost" disabled={busy !== null} onClick={() => make(g)}>
            {busy === g.id ? "Making the meet..." : `Make it a meet in ${g.name}`}
          </button>
        ))}
      </p>
      {error && <p className="hint warn" role="alert">{error}</p>}
    </div>
  );
}
