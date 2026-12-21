"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DRIVE_TAPS, gloveboxFind, TAP_GAP, type GloveItem, type SearchEgg } from "@/lib/eggs";
import { scrollerOf } from "./useSheetDrag";

/** A short message from an Easter egg (plan 28), shown for a few seconds. */
export function useEggSay() {
  const [say, setSay] = useState<string | null>(null);
  const timer = useRef(0);
  const show = useCallback((text: string, ms = 3200) => {
    window.clearTimeout(timer.current);
    setSay(text);
    timer.current = window.setTimeout(() => setSay(null), ms);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { say, show };
}

/**
 * Egg 1: a road's name tapped DRIVE_TAPS times in a row, on its road page.
 * Returns the name's click handler; on the last tap it asks the map (MapShell,
 * "sl-drive") to drive that road.
 */
export function useNameTaps(roadId: string) {
  const n = useRef(0);
  const last = useRef(0);
  return useCallback(() => {
    const now = Date.now();
    n.current = now - last.current < TAP_GAP ? n.current + 1 : 1;
    last.current = now;
    if (n.current < DRIVE_TAPS) return;
    n.current = 0;
    window.dispatchEvent(new CustomEvent("sl-drive", { detail: roadId }));
  }, [roadId]);
}

/** The map side of egg 1: drives the road a "sl-drive" event names. */
export function useDriveEgg(onDrive: (roadId: string) => void) {
  const go = useRef(onDrive);
  useEffect(() => {
    go.current = onDrive;
  });
  useEffect(() => {
    const on = (e: Event) => go.current((e as CustomEvent<string>).detail);
    window.addEventListener("sl-drive", on);
    return () => window.removeEventListener("sl-drive", on);
  }, []);
}

/** Egg 4: the search box says something back (PlaceSearch sends "sl-egg"). */
export function useSearchEgg(onEgg: (egg: SearchEgg) => void) {
  const go = useRef(onEgg);
  useEffect(() => {
    go.current = onEgg;
  });
  useEffect(() => {
    const on = (e: Event) => go.current((e as CustomEvent<SearchEgg>).detail);
    window.addEventListener("sl-egg", on);
    return () => window.removeEventListener("sl-egg", on);
  }, []);
}

/**
 * Egg 3, the glovebox: with the full list scrolled to its end, keep pulling up
 * and the list slides up off a glovebox with something in it. Lets go with a
 * spring. Only the home list, only full height (lower, pushing up grows the sheet).
 */
export function useGlovebox(panel: React.RefObject<HTMLElement | null>, enabled: boolean) {
  const [find, setFind] = useState<readonly GloveItem[] | null>(null);
  const lastFind = useRef<readonly GloveItem[] | null>(null);
  useEffect(() => {
    const el = panel.current;
    if (!el || !enabled) return;
    let t: { y: number; x: number; box: HTMLElement | null; on: boolean; scroller: HTMLElement | null } | null = null;
    const slide = (px: number, spring: boolean) => {
      if (!t?.scroller) return;
      t.scroller.style.transition = spring ? "transform 0.35s cubic-bezier(0.3, 1.3, 0.5, 1)" : "none";
      t.scroller.style.transform = px ? `translateY(${-px}px)` : "";
      // Solid while it slides, so the glovebox shows only below the list.
      t.scroller.style.background = px ? "var(--panel)" : "";
      if (t.box) t.box.style.opacity = String(Math.min(1, px / 90));
    };
    const onStart = (e: TouchEvent) => {
      const target = e.target as Element | null;
      if (e.touches.length !== 1 || !target) return;
      const p = e.touches[0];
      t = { x: p.clientX, y: p.clientY, box: el.querySelector<HTMLElement>(".glovebox"), on: false, scroller: scrollerOf(target, el) };
    };
    const onMove = (e: TouchEvent) => {
      if (!t) return;
      const p = e.touches[0];
      const dy = p.clientY - t.y;
      if (!t.on) {
        const s = t.scroller;
        const atEnd = s && s.scrollTop + s.clientHeight >= s.scrollHeight - 2;
        if (Math.abs(dy) < 7) return;
        if (!(dy < 0 && Math.abs(dy) > Math.abs(p.clientX - t.x) && atEnd)) {
          t = null;
          return;
        }
        t.on = true;
        t.y = p.clientY; // count from here, so it starts smoothly
        el.classList.add("gb-open");
        lastFind.current = gloveboxFind(lastFind.current);
        setFind(lastFind.current);
      }
      e.preventDefault();
      slide(Math.min(170, Math.max(0, -(p.clientY - t.y)) * 0.55), false);
    };
    const onEnd = () => {
      if (t?.on) {
        slide(0, true);
        const s = t.scroller;
        window.setTimeout(() => {
          el.classList.remove("gb-open");
          if (s) s.style.transition = "";
        }, 380);
      }
      t = null;
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [panel, enabled]);
  return find;
}
