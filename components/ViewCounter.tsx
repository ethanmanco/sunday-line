"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { getCountClient } from "@/lib/supabase";
import { isSiteAdmin, useSiteAdmin } from "@/lib/useSiteAdmin";
import { countingAllowed, NO_COUNT_KEY, pageForPath, visitorKind, visitSource, whenPersonHere } from "@/lib/viewCount";
import { statsDay } from "@/lib/time";

const VISIT_KEY = "sl-visit-counted";

/** Supabase calls run only when awaited; a missed count is fine. */
function send(call: PromiseLike<unknown>) {
  call.then(() => undefined, () => undefined);
}

/**
 * Adds one to the anonymous page view count for each page shown, one visit
 * per browser session (11.66), a new or returning visitor once a day
 * (13.17), and where the visit came from (18.1). Nothing about the visitor is sent.
 * Bots don't count, and a visit counts once someone seems to be there (plan 167).
 */
export default function ViewCounter() {
  const pathname = usePathname();
  const { ready, user } = useAuth();
  const admin = useSiteAdmin();
  const last = useRef<string | null>(null);

  // The site admin's visits never count (13.17): this device stops counting,
  // even signed out, once they've signed in on it. That covers Vercel's count
  // too. (Counts go without the sign-in since plan 19, so the database can't
  // tell who's visiting.)
  useEffect(() => {
    if (!admin) return;
    try {
      localStorage.setItem(NO_COUNT_KEY, "1");
    } catch {
      // No storage: signed-in visits still don't count.
    }
  }, [admin]);

  useEffect(() => {
    if (!ready || !pathname || pathname === last.current) return;
    last.current = pathname;
    const sb = getCountClient();
    if (!sb || admin || !countingAllowed()) return;
    const counted = pageForPath(pathname);
    if (!counted) return;
    // Read on arrival: the address can lose its ?ref= before the visit counts.
    const from = visitSource(document.referrer, location.href);
    // Signed in: wait for the admin check, so the admin's first visit on a new
    // device doesn't count either.
    (user ? isSiteAdmin(user.id) : Promise.resolve(false)).then((isAdmin) => {
      if (!isAdmin) whenPersonHere(() => countVisit(sb, counted, Boolean(user), from));
    });
  }, [ready, user, pathname, admin]);

  return null;
}

type CountClient = NonNullable<ReturnType<typeof getCountClient>>;

/** One page view, and on the first page of a visit the visit's own counts. */
function countVisit(sb: CountClient, counted: { page: string; road?: string | null }, member: boolean, from: string) {
  const pages: string[] = [];
  try {
    if (sessionStorage.getItem(VISIT_KEY) !== "1") {
      sessionStorage.setItem(VISIT_KEY, "1");
      pages.push(member ? "visit_member" : "visit_guest");
      const kind = visitorKind(localStorage, statsDay());
      if (kind) pages.push(kind);
      // Where this visit came from (18.1): one word, never the address itself.
      pages.push(`visit_from_${from}`);
    }
  } catch {
    // Private browsing without storage: just count the page.
  }
  pages.push(counted.page);
  send(countAll(sb, pages, counted.road ?? null));
}

/** All of it in one call (plan 54); one call per name if the database doesn't have count_visit yet. */
async function countAll(sb: CountClient, pages: string[], road: string | null) {
  if (pages.length === 1) {
    await sb.rpc("count_view", { p_page: pages[0], p_road: road });
    return;
  }
  const { error } = await sb.rpc("count_visit", { p_pages: pages, p_road: road });
  if (error?.code === "PGRST202") for (const p of pages) send(sb.rpc("count_view", { p_page: p, p_road: p === "road" ? road : null }));
}
