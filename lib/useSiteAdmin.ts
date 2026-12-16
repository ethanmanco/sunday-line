"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { getSupabase } from "@/lib/supabase";

// One check per signed-in person per page load.
let cached: { userId: string; admin: Promise<boolean> } | null = null;

/** Whether this signed-in person is the site admin (checked once per page load). */
export function isSiteAdmin(userId: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return Promise.resolve(false);
  if (cached?.userId !== userId) {
    const check = sb.rpc("am_site_admin").then(({ data }) => Boolean(data), () => false);
    cached = { userId, admin: Promise.resolve(check) };
  }
  return cached.admin;
}

/** True for the site admin. Only shows links: the database refuses everyone else. */
export function useSiteAdmin(): boolean {
  const { user } = useAuth();
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    const sb = getSupabase();
    if (!user || !sb) {
      setAdmin(false);
      return;
    }
    let live = true;
    isSiteAdmin(user.id).then((ok) => live && setAdmin(ok));
    return () => {
      live = false;
    };
  }, [user]);
  return admin;
}
