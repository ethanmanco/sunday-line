"use client";

import { useEffect, useRef } from "react";
import Link from "./HoverLink";
import Avatar from "./Avatar";
import { useAuth } from "./AuthProvider";
import { accountsEnabled } from "@/lib/supabase";
import { signInFromHere } from "@/lib/pendingAction";
import { openFeedback } from "@/lib/feedback";
import { countLabel, useUnreadMessages } from "@/lib/useUnread";
import { useSiteAdmin } from "@/lib/useSiteAdmin";
import { usePendingSpots } from "@/lib/usePendingSpots";
import { mapLookName, openMapLook, savedMapStyle, savedSatellite } from "@/lib/mapThemes";

const svg = (d: React.ReactNode) => (
  <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{d}</svg>
);

/**
 * The menu under your avatar (plan 23), the same in the installed app, a phone
 * browser, and on a computer: you, the social pages, then Map look, Settings,
 * Send feedback, and About. Signed out: Groups, Map look, Send feedback, About,
 * and Sign in.
 */
export default function YouMenu({ signedIn, notes, onClose }: { signedIn: boolean; notes: number; onClose: () => void }) {
  const { profile } = useAuth();
  const admin = useSiteAdmin();
  const submitted = usePendingSpots(admin);
  const messages = useUnreadMessages();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("a, button:not(.you-scrim)")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // Map look opens over the map, so it's offered on the map pages (sign-in and admin pages have none).
  const onMap = !!document.querySelector(".shell");
  const look = mapLookName(savedMapStyle(), savedSatellite());

  const row = (href: string, label: string, icon: React.ReactNode, count = 0) => (
    <Link href={href} className="you-row" onClick={onClose}>
      {icon}
      <span>{label}</span>
      {count > 0 && <span className="badge">{countLabel(count)}</span>}
    </Link>
  );

  return (
    <>
      <button type="button" className="you-scrim" aria-label="Close the menu" onClick={onClose} />
      <div className="you-menu" ref={box} role="dialog" aria-label={signedIn ? "You" : "Menu"}>
        {signedIn && profile && (
          <>
            <div className="you-head">
              <Avatar person={profile} size={48} />
              <div>
                <b>{profile.display_name}</b>
                <span className="fine">@{profile.username}</span>
              </div>
            </div>
            <div className="you-buttons">
              <Link href={`/u/${profile.username}`} className="button" onClick={onClose}>Your profile</Link>
              <Link href="/me" className="button ghost" onClick={onClose}>Edit profile</Link>
            </div>
            {row("/notifications", "Notifications", svg(<><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2.2 2.2 0 0 0 4 0" /></>), notes)}
            {row("/messages", "Messages", svg(<path d="M4 5h16v11H8l-4 4z" />), messages)}
            {row("/spots", "Your spots", svg(<><path d="M12 21s-6-5.5-6-11a6 6 0 1 1 12 0c0 5.5-6 11-6 11z" /><circle cx="12" cy="10" r="2.2" /></>))}
            <div className="you-sep" />
          </>
        )}
        {row("/groups", "Groups", svg(<><circle cx="9" cy="8" r="3.2" /><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" /><circle cx="17" cy="8.5" r="2.6" /><path d="M17 13.6c2.4.3 4 2.1 4 4.9" /></>))}
        {signedIn && row("/people", "People", svg(<><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20c.8-3.8 3.8-6 7.5-6s6.7 2.2 7.5 6" /></>))}
        <div className="you-sep" />
        {onMap && (
          <button type="button" className="you-row" onClick={() => { onClose(); openMapLook(); }}>
            {svg(<><path d="M12 3 2.5 8 12 13l9.5-5z" /><path d="m2.5 12.5 9.5 5 9.5-5" /><path d="m2.5 17 9.5 5 9.5-5" /></>)}
            <span>Map look</span>
            <span className="you-note">{look}</span>
          </button>
        )}
        {signedIn && row("/settings", "Settings", svg(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>))}
        {accountsEnabled && (
          <button type="button" className="you-row" onClick={() => { onClose(); openFeedback(); }}>
            {svg(<><path d="M4 5h16v11H8l-4 4z" /><path d="M12 8v3.4M12 13.6v.1" /></>)}
            <span>Send feedback</span>
          </button>
        )}
        {signedIn && admin && row("/admin/spots", "Review submitted spots", svg(<><path d="M9 4.5H6a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V5.5a1 1 0 0 0-1-1h-3" /><path d="M9 3h6v3.5H9z" /><path d="m8.5 13.5 2.5 2.5 4.5-5" /></>), submitted)}
        {signedIn && admin && row("/admin/stats", "Site stats", svg(<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />))}
        {row("/about", "About and map credits", svg(<><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></>))}
        {!signedIn && accountsEnabled && (
          <div className="you-buttons">
            <Link href="/signin" className="button" onClick={() => { signInFromHere(); onClose(); }}>Sign in</Link>
          </div>
        )}
      </div>
    </>
  );
}
