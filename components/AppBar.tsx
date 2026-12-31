"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "./HoverLink";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import PlaceSearch from "./PlaceSearch";
import Avatar from "./Avatar";
import ViewSeg from "./ViewSeg";
import YouMenu from "./YouMenu";
import { useAuth, useSignedIn } from "./AuthProvider";
import { TRIPS_ON } from "@/lib/config";
import { useMapShell } from "@/lib/mapShell";
import { countLabel, useUnreadMessages, useUnreadNotifications } from "@/lib/useUnread";
import { VIEWS, type View } from "@/lib/roads";

// The road lists, from the same list as the filters (all but "All").
// Bounties is a pill for members only (15.4); everyone still has it in the list's filters.
const VIEW_PILLS = VIEWS.filter((v) => v.key !== "all");

/**
 * The installed phone app's top (11.51), in place of the top bar: the map runs
 * up under the status bar like Google Maps, with a floating search, a messages
 * button and your avatar (notification count on it, like Instagram), and the
 * road types in one glass capsule. Everything else is in the menu under your avatar.
 * CSS shows it only in the installed app in portrait (html.app-on, set in the
 * layout before the first paint; ?app=1 tries it in a phone browser, ?app=0 stops).
 */
export default function AppBar({ home, children }: { home: boolean; children?: React.ReactNode }) {
  const shell = useMapShell();
  const { profile } = useAuth();
  const pathname = usePathname();
  const messages = useUnreadMessages();
  const notes = useUnreadNotifications();
  const [menu, setMenu] = useState(false);
  const youButton = useRef<HTMLButtonElement>(null);
  // Stable, so the open menu doesn't re-grab focus on every map move; focus
  // goes back to the button that opened it (11.82).
  const closeMenu = useCallback(() => {
    setMenu(false);
    youButton.current?.focus();
  }, []);
  const signedIn = useSignedIn();

  // A new page closes the menu.
  useEffect(() => setMenu(false), [pathname]);

  const view = shell?.filters.view;
  // A tap picks a road type; a tap on the one you're on opens the list (or
  // closes it), with no hidden double tap or long press (plan 28).
  const pick = (key: View) => {
    if (!shell) return;
    if (shell.showRoads && view === key) {
      if (shell.isSheet) shell.setSheet(shell.sheet === "half" || shell.sheet === "full" ? "closed" : "half");
      return;
    }
    shell.setShowRoads(true);
    shell.setFilters({ ...shell.filters, view: key });
  };
  return (
    <div className="app-bar">
      <div className="app-bar-row">
        <div className="app-search">
          <Link
            href="/"
            className="app-home"
            aria-label="Sunday Line home"
            onClick={(e) => {
              const el = e.currentTarget;
              setTimeout(() => el.blur(), 150);
              if (pathname === "/") {
                e.preventDefault();
                window.dispatchEvent(new Event("sl-home"));
              }
            }}
          >
            <span className="brand-mark" aria-hidden="true" />
          </Link>
          <PlaceSearch trips={TRIPS_ON} />
        </div>
        {signedIn && (
          <Link href="/messages" className="app-round" aria-label={messages ? `Messages, ${messages} unread` : "Messages"}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path d="M4 5h16v11H8l-4 4z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
            </svg>
            {messages > 0 && <span className="app-count" aria-hidden="true">{countLabel(messages)}</span>}
          </Link>
        )}
        <button
          ref={youButton}
          type="button"
          className="app-round app-you"
          aria-expanded={menu}
          aria-label={signedIn ? (notes ? `You, ${notes} new notifications` : "You") : "Menu"}
          onClick={() => setMenu(!menu)}
        >
          {signedIn ? (
            <Avatar person={profile!} size={40} />
          ) : (
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <circle cx="12" cy="8.5" r="3.8" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M4.5 20c.8-3.8 3.8-6 7.5-6s6.7 2.2 7.5 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          )}
          {notes > 0 && <span className="app-count" aria-hidden="true">{countLabel(notes)}</span>}
        </button>
      </div>
      <div className="app-pills">
        {home && shell && (
          <ViewSeg
            views={VIEW_PILLS.filter((p) => signedIn || p.key !== "bounties")}
            current={shell.showRoads ? view ?? null : null}
            onPick={pick}
            opens
          />
        )}
        {children}
      </div>
      {/* The menu goes on the page itself, so it opens over whatever sheet is up
          (a list, road, spot, or group); closing it leaves that sheet as it was (11.91). */}
      {menu && createPortal(<YouMenu signedIn={signedIn} notes={notes} onClose={closeMenu} />, document.body)}
    </div>
  );
}
