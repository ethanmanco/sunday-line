"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "./HoverLink";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { accountsEnabled } from "@/lib/supabase";
import { signInFromHere } from "@/lib/pendingAction";
import Avatar from "./Avatar";
import YouMenu from "./YouMenu";
import { useAuth, useSignedIn } from "./AuthProvider";
import { useUnreadNotifications } from "@/lib/useUnread";

/**
 * Your avatar in the top bar (phone browsers and computers). It opens the same
 * You menu as the installed app (plan 23); before, it went to your profile.
 */
export default function AccountLink() {
  const { ready, user, profile } = useAuth();
  const signedIn = useSignedIn();
  const notes = useUnreadNotifications();
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setMenu(false);
    button.current?.focus();
  }, []);
  // A new page closes the menu.
  useEffect(() => setMenu(false), [pathname]);

  if (!accountsEnabled || !ready) return null;
  if (!user) return <Link href="/signin" className="nav-signin" onClick={signInFromHere}>Sign in</Link>;
  if (!profile) return <Link href="/me">Me</Link>;
  return (
    <>
      <button
        ref={button}
        type="button"
        className="account-link"
        aria-expanded={menu}
        aria-label={`You, ${profile.display_name}`}
        onClick={() => setMenu(!menu)}
      >
        <Avatar person={profile} size={28} />
        <span className="account-name">{profile.display_name}</span>
      </button>
      {menu && createPortal(<YouMenu signedIn={signedIn} notes={notes} onClose={close} />, document.body)}
    </>
  );
}
