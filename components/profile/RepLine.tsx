"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";
import { useMapShell } from "@/lib/mapShell";

interface Rep {
  points: number;
  confirmed: number;
  dismissed: number;
  trusted: boolean;
  /** Roads they added to the public map, and how many are driver's roads (plan 130). */
  added?: number;
  drivers?: number;
}

/**
 * A member's rep (11.78): points from road checks the site admin confirmed,
 * and how often their checks held up. Accuracy is the point, so it's shown
 * next to the number. Roads they added to the public map earn rep too (plan 130).
 * Nothing shows for members with neither, except a pointer to Bounties on your own profile.
 */
export default function RepLine({ userId, isMe }: { userId: string; isMe: boolean }) {
  const [rep, setRep] = useState<Rep | null>(null);
  const shell = useMapShell();

  useEffect(() => {
    let live = true;
    getSupabase()?.rpc("rep_summary", { p_user: userId }).single()
      .then(({ data }) => { if (live) setRep((data as Rep | null) ?? null); });
    return () => { live = false; };
  }, [userId]);

  if (!rep) return null;
  const decided = rep.confirmed + rep.dismissed;
  const added = rep.added ?? 0;
  if (!decided && !added) {
    return isMe ? (
      <p className="rep-line fine">
        Rep 0. Answer{" "}
        <Link href="/" onClick={() => { shell?.setFilters({ ...shell.filters, view: "bounties", sort: "overall" }); shell?.setShowRoads(true); }}>
          Bounties
        </Link>{" "}
        near you, or put a road Sunday Line doesn&apos;t have on the public map.
      </p>
    ) : null;
  }
  const right = Math.round((rep.confirmed / decided) * 100);
  return (
    <p className="rep-line">
      <b>Rep {rep.points}</b>
      <span className="fine">
        {added > 0 && ` · ${added} ${added === 1 ? "road" : "roads"} added${rep.drivers ? `, ${rep.drivers} driver's ${rep.drivers === 1 ? "road" : "roads"}` : ""}`}
        {decided > 0 && ` · ${rep.confirmed} confirmed road ${rep.confirmed === 1 ? "check" : "checks"}, ${right}% right`}
      </span>
      {rep.trusted && <span className="trusted-badge" title="5 or more confirmed checks, at least 80% right">Trusted checker</span>}
    </p>
  );
}
