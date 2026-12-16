"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { getCountClient } from "@/lib/supabase";
import { isSiteAdmin, useSiteAdmin } from "@/lib/useSiteAdmin";
import { countingAllowed, NO_COUNT_KEY, pageForPath, visitorKind, visitSource } from "@/lib/viewCount";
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
    // Signed in: wait for the admin check, so the admin's first visit on a new
    // device doesn't count either.
    (user ? isSiteAdmin(user.id) : Promise.resolve(false)).then((isAdmin) => {
      if (!isAdmin) countVisit(sb, counted, Boolean(user));
    });
  }, [ready, user, pathname, admin]);

  return null;
}

/** One page view, and on the first page of a visit the visit's own counts. */
function countVisit(
  sb: NonNullable<ReturnType<typeof getCountClient>>,
  counted: { page: string; road?: string | null },
  member: boolean,
) {
  try {
    if (sessionStorage.getItem(VISIT_KEY) !== "1") {
      sessionStorage.setItem(VISIT_KEY, "1");
      send(sb.rpc("count_view", { p_page: member ? "visit_member" : "visit_guest" }));
      const kind = visitorKind(localStorage, statsDay());
      if (kind) send(sb.rpc("count_view", { p_page: kind }));
      // Where this visit came from (18.1): one word, never the address itself.
      send(sb.rpc("count_view", { p_page: `visit_from_${visitSource(document.referrer, location.href)}` }));
    }
  } catch {
    // Private browsing without storage: just count the page.
  }
  send(sb.rpc("count_view", { p_page: counted.page, p_road: counted.road ?? null }));
}
