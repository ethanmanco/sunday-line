import { useEffect, useMemo, useState } from "react";
import { daysLeft, niceText, type NiceDay, type NiceWeekend } from "@/lib/niceWeekend";

export interface Nice {
  kind: "nice";
  short: string;
  days: NiceDay[];
  /** Where the app opened, rather than somewhere looked at since: only there does it say so by itself. */
  here: boolean;
}

/** The same half degree or the one next to it: a nudge of the map isn't somewhere else. */
const isBeside = (a: string, b: string) => {
  const [y, x] = a.split(",").map(Number), [v, u] = b.split(",").map(Number);
  return Math.abs(y - v) <= 0.5 && Math.abs(x - u) <= 0.5;
};

/**
 * A good weekend for a drive where the map is (plan 141). `ask`: the map is close
 * enough to mean a place, and nothing rarer is on. `hold`: its card is open, so
 * moving the map doesn't change it.
 */
export function useNiceWeekend(lat: number, lon: number, now: number, ask: boolean, hold: boolean): Nice | null {
  const [found, setFound] = useState<{ at: string; weekend: NiceWeekend } | null>(null);
  const [first, setFirst] = useState("");
  const at = `${lat},${lon}`;
  const weekday = new Date(now).getDay();
  const on = ask && (weekday === 0 || weekday > 3);
  useEffect(() => {
    if (!on || hold) return;
    const work = new AbortController();
    // The map settles first.
    const t = setTimeout(() => {
      fetch(`/api/weekend?at=${at}`, { signal: work.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((weekend: NiceWeekend | null) => {
          setFound(weekend && { at, weekend });
          setFirst((was) => was || at);
        })
        .catch(() => {});
    }, 700);
    return () => {
      clearTimeout(t);
      work.abort();
    };
  }, [at, on, hold]);
  return useMemo(() => {
    const days = found && (on || hold) ? daysLeft(found.weekend, now) : [];
    return found && days.length ? { kind: "nice", short: niceText(found.weekend, days, now), days, here: isBeside(found.at, first) } : null;
  }, [found, first, now, on, hold]);
}
