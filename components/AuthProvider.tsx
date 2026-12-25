"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { forgetAction } from "@/lib/pendingAction";
import { accountsEnabled, forgetDevice, getSupabase, OWN_PROFILE_COLUMNS, type OwnProfile } from "@/lib/supabase";

interface AuthState {
  ready: boolean;
  user: User | null;
  profile: OwnProfile | null;
  /** Signed in, but the profile couldn't be loaded (no signal): not the same as having none. */
  profileFailed: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({
  ready: true,
  user: null,
  profile: null,
  profileFailed: false,
  refreshProfile: async () => {},
  signOut: async () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

/** Signed in with a profile: what menus and member-only buttons check. */
export function useSignedIn() {
  const { ready, user, profile } = useContext(AuthContext);
  return accountsEnabled && ready && !!user && !!profile;
}

const RETRY_MS = 5000;

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<OwnProfile | null>(null);
  const [profileFailed, setProfileFailed] = useState(false);
  // Who the page is for right now, so a slow reply for someone else is dropped.
  const current = useRef<string | null>(null);

  /**
   * Load the profile, then show the account and the profile together. Supabase
   * says "signed in" again every time the tab comes back into view, so the same
   * person keeps the same objects: a new one would reload pages and empty
   * half-filled forms.
   */
  const show = useCallback(async (u: User | null, changed = false) => {
    const sb = getSupabase();
    current.current = u?.id ?? null;
    if (!sb || !u) {
      setUser(null);
      setProfile(null);
      setProfileFailed(false);
      return;
    }
    const { data, error } = await sb.from("profiles").select(OWN_PROFILE_COLUMNS).eq("id", u.id).maybeSingle();
    if (current.current !== u.id) return;
    const loaded = (data as OwnProfile | null) ?? null;
    setUser((was) => (was?.id === u.id && !changed ? was : u));
    setProfile((was) => {
      const mine = was?.id === u.id ? was : null;
      if (error) return mine;
      return mine && JSON.stringify(mine) === JSON.stringify(loaded) ? mine : loaded;
    });
    setProfileFailed(!!error);
  }, []);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) {
      setReady(true);
      return;
    }
    (async () => {
      const { data, error } = await sb.auth.getUser();
      // No signal isn't signed out: go by the sign-in this device has.
      const offline = error?.name === "AuthRetryableFetchError";
      await show(offline ? (await sb.auth.getSession()).data.session?.user ?? null : data.user);
      setReady(true);
    })();
    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      const u = session?.user ?? null;
      // Run outside the auth callback, as Supabase recommends.
      setTimeout(() => show(u, event === "USER_UPDATED"), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [show]);

  // Try again until the profile loads.
  useEffect(() => {
    if (!profileFailed || profile || !user) return;
    const t = setInterval(() => show(user), RETRY_MS);
    return () => clearInterval(t);
  }, [profileFailed, profile, user, show]);

  const value = useMemo<AuthState>(() => ({
    ready,
    user,
    profile,
    profileFailed: profileFailed && !profile,
    refreshProfile: () => show(user),
    signOut: async () => {
      // This device stops getting their notifications (11.43).
      await import("@/lib/push").then((m) => m.turnPushOff()).catch(() => {});
      await getSupabase()?.auth.signOut();
      // A tap waiting for a sign-in was theirs, not the next person's, and so
      // are where they were headed, codes they asked for, and meets they made.
      forgetAction();
      forgetDevice();
      // Nor are their own spots kept offline (plan 135).
      await import("@/lib/offline").then((m) => m.refreshKept(null, null, null)).catch(() => {});
      await show(null);
    },
  }), [ready, user, profile, profileFailed, show]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
