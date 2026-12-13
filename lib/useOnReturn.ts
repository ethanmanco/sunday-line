"use client";

import { useEffect, useRef } from "react";

/** Away for less than this and the page is still fresh. */
const AWAY_MS = 20_000;

/** Run `fn` when someone comes back to the page after a while (another tab, another app). */
export function useOnReturn(fn: () => void, on = true) {
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  useEffect(() => {
    if (!on) return;
    let left = document.visibilityState === "hidden" ? Date.now() : null;
    const check = () => {
      if (document.visibilityState === "hidden") left = Date.now();
      else if (left !== null) {
        if (Date.now() - left >= AWAY_MS) latest.current();
        left = null;
      }
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [on]);
}
