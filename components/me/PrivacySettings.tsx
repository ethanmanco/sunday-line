"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { getSupabase, type DmPolicy, type OwnProfile } from "@/lib/supabase";

/** Private profile and who can message you (moved from Edit profile to Settings, plan 23). */
export default function PrivacySettings({ profile }: { profile: OwnProfile }) {
  const { refreshProfile } = useAuth();
  const [isPrivate, setIsPrivate] = useState(profile.is_private);
  const [dmPolicy, setDmPolicy] = useState<DmPolicy>(profile.dm_policy);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setIsPrivate(profile.is_private);
    setDmPolicy(profile.dm_policy);
  }, [profile.is_private, profile.dm_policy]);

  const changed = isPrivate !== profile.is_private || dmPolicy !== profile.dm_policy;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    setMessage(null);
    const { error } = await sb.from("profiles").update({ is_private: isPrivate, dm_policy: dmPolicy }).eq("id", profile.id);
    setBusy(false);
    if (error) {
      setMessage("Couldn't save. Check your connection and try again.");
      return;
    }
    await refreshProfile();
    setMessage("Saved.");
  }

  return (
    <form onSubmit={save} className="form">
      <label className="check">
        <input type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} />
        <span>
          Private profile. Only followers you approve see your garage, photos, and follow lists. Your name, picture,
          bio, and road ratings stay public.
        </span>
      </label>
      <fieldset>
        <legend>Who can message you</legend>
        <div className="seg">
          {([["everyone", "Everyone"], ["following", "People I follow"], ["nobody", "Nobody"]] as [DmPolicy, string][]).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={dmPolicy === k} onClick={() => setDmPolicy(k)}>{label}</button>
          ))}
        </div>
        <span className="fine">People you message first can always reply. Blocked people can never message you. With a private profile, messages from people you don&apos;t follow and haven&apos;t approved wait until you accept their follow request.</span>
      </fieldset>
      {profile.is_private && !isPrivate && (
        <p className="fine warn">Going public approves everyone waiting to follow you.</p>
      )}
      <button type="submit" className="button" disabled={busy || !changed}>
        {busy ? "Saving..." : "Save privacy"}
      </button>
      {message && <p className="hint" role="status">{message}</p>}
    </form>
  );
}
