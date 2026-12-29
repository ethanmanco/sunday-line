"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import FeedbackButton from "@/components/FeedbackButton";
import PushToggle from "@/components/PushToggle";
import DeleteAccount from "@/components/me/DeleteAccount";
import PrivacySettings from "@/components/me/PrivacySettings";
import { useMapShell } from "@/lib/mapShell";
import { mapLookName, openMapLook } from "@/lib/mapThemes";
import { rememberReturn } from "@/lib/supabase";
import { useSiteAdmin } from "@/lib/useSiteAdmin";

/**
 * Settings (plan 23): the switches that were spread around the app, in one
 * place. The map look, notifications on this device, privacy, signing out, and
 * deleting the account (plan 45).
 * Your name, pictures, and garage stay on Edit profile.
 */
export default function Settings() {
  const router = useRouter();
  const shell = useMapShell();
  const { ready, user, profile, signOut } = useAuth();
  const admin = useSiteAdmin();

  return (
    <div className="page narrow settings">
      <h1>Settings</h1>

      <section aria-labelledby="set-map">
        <h2 id="set-map">Map</h2>
        <button type="button" className="setting-row" onClick={openMapLook}>
          <span>Map look</span>
          <span className="setting-value">{shell ? mapLookName(shell.mapStyle, shell.satellite) : ""}</span>
        </button>
        <p className="fine">The map style also sets the app&apos;s colors. It&apos;s kept on this device.</p>
      </section>

      {!ready ? (
        <p className="fine">Loading...</p>
      ) : !user || !profile ? (
        <p>
          <Link href="/signin" onClick={() => rememberReturn("/settings")}>Sign in</Link> to turn on notifications and
          choose who can message you.
        </p>
      ) : (
        <>
          <section aria-labelledby="set-notes">
            <h2 id="set-notes">Notifications</h2>
            <PushToggle unsupportedNote="This browser can't show notifications. They still show on the notifications page." />
          </section>

          <section aria-labelledby="set-privacy">
            <h2 id="set-privacy">Privacy</h2>
            <PrivacySettings profile={profile} />
          </section>

          <section aria-labelledby="set-account">
            <h2 id="set-account">Account</h2>
            <p className="row">
              <Link href="/me">Edit profile</Link>
              <Link href="/spots">Your spots</Link>
              {admin && <Link href="/admin/spots">Review submitted spots</Link>}
              {admin && <Link href="/admin/stats">Site stats</Link>}
            </p>
            <p className="fine signed-in">Signed in as {user.email}. Your email is never shown to other people.</p>
            <button type="button" className="button ghost" onClick={async () => { await signOut(); router.replace("/"); }}>
              Sign out
            </button>
            <DeleteAccount />
          </section>
        </>
      )}

      <p className="fine settings-about"><Link href="/about">About Sunday Line, terms, and privacy</Link></p>
      <p className="fine"><FeedbackButton className="link">Send feedback or report a bug</FeedbackButton></p>
    </div>
  );
}
