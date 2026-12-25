"use client";

import { useEffect, useState } from "react";
import { SkyIcon } from "./Tonight";
import { skyTonight, type SkyEvent } from "@/lib/sky";

/** One quiet line on a route (plan 139): what the sky has that night, if anything. `day`: "2027-01-03", or today without it. */
export default function SkyLine({ at, day }: { at: [number, number] | null | undefined; day?: string }) {
  const [e, setE] = useState<SkyEvent | null>(null);
  const lon = at?.[0], lat = at?.[1];
  useEffect(() => {
    if (lon === undefined || lat === undefined) return setE(null);
    setE(skyTonight(day ? new Date(`${day}T13:00`).getTime() : Date.now(), [lon, lat])[0] ?? null);
  }, [lon, lat, day]);
  if (!e) return null;
  const when = e.kind.startsWith("solar") ? (day ? "that day" : e.short.split(" ").pop()) : day ? "that night" : "tonight";
  const [k, v] = e.facts[0];
  return <p className="sky-line fine"><SkyIcon kind={e.kind} size={18} /><span>{e.name} {when}, {k.toLowerCase()} {v.replace("About", "about")}</span></p>;
}
