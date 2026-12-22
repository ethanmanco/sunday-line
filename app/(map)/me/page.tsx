"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import GalleryEditor from "@/components/me/GalleryEditor";
import GarageEditor from "@/components/me/GarageEditor";
import PeopleManager from "@/components/me/PeopleManager";
import ProfileEditor from "@/components/me/ProfileEditor";
import WhatDoYouDrive from "@/components/me/WhatDoYouDrive";
import UsernameField, { BLOCKING, profileSaveError, type Availability } from "@/components/me/UsernameField";
import { getSupabase, rememberReturn, takeReturn, USERNAME_PATTERN } from "@/lib/supabase";
import { GITHUB_URL } from "@/lib/config";
import { useSiteAdmin } from "@/lib/useSiteAdmin";

export default function Me() {
  const router = useRouter();
  const { ready, user, profile, profileFailed, signOut } = useAuth();
  const admin = useSiteAdmin();
  // Just made a profile: ask what they drive before going on (13.10).
  const [welcome, setWelcome] = useState(false);

  if (!ready) return <div className="page narrow"><p>Loading...</p></div>;
  if (!user) {
    return (
      <div className="page narrow">
        <h1>Your profile</h1>
        <p><Link href="/signin" onClick={() => rememberReturn("/me")}>Sign in</Link> to rate roads and keep a profile.</p>
      </div>
    );
  }

  const signOutButton = (
    <>
      <p className="fine signed-in">Signed in as {user.email}. Your email is never shown to other people.</p>
      <button type="button" className="button ghost" onClick={async () => { await signOut(); router.replace("/"); }}>
        Sign out
      </button>
    </>
  );

  if (profileFailed) {
    return (
      <div className="page narrow">
        <h1>Your profile</h1>
        <p role="status">Couldn&apos;t load your profile. Check your connection. Trying again...</p>
        {signOutButton}
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="page narrow">
        <h1>Set up your profile</h1>
        <CreateProfile userId={user.id} onCreated={() => setWelcome(true)} />
        {signOutButton}
      </div>
    );
  }

  if (welcome) {
    return (
      <div className="page narrow">
        <h1>What do you drive or ride?</h1>
        <WhatDoYouDrive onDone={() => { setWelcome(false); router.replace(takeReturn() ?? "/me"); }} />
      </div>
    );
  }

  return (
    <div className="page narrow me">
      <h1>Your profile</h1>
      <p className="row">
        <Link href={`/u/${profile.username}`}>See your profile as others do</Link>
        <Link href="/spots">Your spots</Link>
      </p>
      <ProfileEditor profile={profile} />
      <GarageEditor userId={user.id} />
      <GalleryEditor userId={user.id} />
      <PeopleManager userId={user.id} />
      <h2>Account</h2>
      <p><Link href="/settings">Settings</Link> <span className="fine">notifications, privacy, sign out</span></p>
      {admin && <p className="row"><Link href="/admin/spots">Review submitted spots</Link> <Link href="/admin/stats">Site stats</Link> <span className="fine">(only you can see this)</span></p>}
      <p><Link href="/about">About Sunday Line, terms, and privacy</Link></p>
      <p className="fine quiet-star">
        Enjoying Sunday Line? <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer"><span aria-hidden="true">&#9733;</span> Star it on GitHub</a>
      </p>
    </div>
  );
}

function CreateProfile({ userId, onCreated }: { userId: string; onCreated: () => void }) {
  const { refreshProfile } = useAuth();
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [availability, setAvailability] = useState<Availability>("idle");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb) return;
    if (!USERNAME_PATTERN.test(username)) {
      setMessage("Usernames are 3 to 20 letters, numbers, or underscores.");
      return;
    }
    setBusy(true);
    setMessage(null);
    const { error } = await sb.from("profiles").insert({ id: userId, username, display_name: name.trim() || username });
    setBusy(false);
    if (error) {
      setMessage(profileSaveError(error.code, error.message));
      return;
    }
    onCreated();
    await refreshProfile();
  }

  return (
    <form onSubmit={save} className="form">
      <UsernameField value={username} current={null} onChange={setUsername} onAvailability={setAvailability} />
      <label>
        <span>Display name (optional, shown with your ratings)</span>
        <input maxLength={40} placeholder={username || "Your name"} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="check">
        <input type="checkbox" required checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>
          I&apos;ll follow traffic laws and posted limits, and I use Sunday Line at my own risk.{" "}
          <Link href="/about#terms">Terms of use</Link>
        </span>
      </label>
      <button type="submit" className="button" disabled={busy || BLOCKING.includes(availability)}>
        {busy ? "Saving..." : "Create profile"}
      </button>
      {message && <p className="hint" role="status">{message}</p>}
      <p className="fine">Next: what you drive or ride. A picture and photos can come later.</p>
    </form>
  );
}
