"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { getSupabase } from "@/lib/supabase";

type Sb = NonNullable<ReturnType<typeof getSupabase>>;

/** Every file in one folder of a bucket that this person may see, removed. */
async function clearFolder(sb: Sb, bucket: string, folder: string): Promise<void> {
  for (;;) {
    const { data, error } = await sb.storage.from(bucket).list(folder, { limit: 100 });
    if (error) throw error;
    const names = (data ?? []).filter((f) => f.id).map((f) => `${folder}/${f.name}`);
    if (!names.length) return;
    const { data: gone, error: rmError } = await sb.storage.from(bucket).remove(names);
    if (rmError) throw rmError;
    // Nothing removed: the rest aren't theirs to remove, so stop rather than loop.
    if (!gone?.length) return;
  }
}

/**
 * Delete your account (plan 45): your files first (pictures, garage and
 * gallery, road photos, chat photos, and the pictures of groups you're the
 * only member of), then the account, which takes the profile and everything
 * of yours with it. Groups you organize pass to the next member.
 */
export default function DeleteAccount() {
  const router = useRouter();
  const { user, profile, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!user || !profile) return null;
  const name = profile.username ?? "";
  const ready = !!name && typed.trim().toLowerCase() === name.toLowerCase();

  const run = async () => {
    const sb = getSupabase();
    if (!sb || !ready) return;
    setBusy(true);
    setError(null);
    try {
      const me = user.id;
      const { data: solo, error: soloError } = await sb.rpc("my_solo_groups");
      if (soloError) throw soloError;
      const { data: sent, error: sentError } = await sb.from("messages").select("media_path").eq("sender_id", me).not("media_path", "is", null);
      if (sentError) throw sentError;
      const chatFiles = (sent ?? []).map((m) => m.media_path).filter((p): p is string => !!p);
      await clearFolder(sb, "profile-images", me);
      await clearFolder(sb, "profile-media", me);
      await clearFolder(sb, "road-photos", "road");
      for (const g of (solo as string[] | null) ?? []) await clearFolder(sb, "group-images", g);
      for (let i = 0; i < chatFiles.length; i += 100) {
        const { error: rmError } = await sb.storage.from("message-media").remove(chatFiles.slice(i, i + 100));
        if (rmError) throw rmError;
      }
      const { error: delError } = await sb.rpc("delete_my_account");
      if (delError) throw delError;
    } catch {
      setBusy(false);
      setError("Couldn't finish deleting your account. Try again.");
      return;
    }
    await signOut();
    router.replace("/");
  };

  if (!open) {
    return (
      <p>
        <button type="button" className="link danger" onClick={() => setOpen(true)}>Delete account</button>
      </p>
    );
  }
  return (
    <div className="form delete-account">
      <p>
        This deletes your profile, garage, photos, reviews, spots, heads-ups, and the messages you sent. Groups you
        organize pass to the next member, and groups where you&apos;re the only member are deleted. It can&apos;t be undone.
      </p>
      <label>
        Type your username, {name}, to confirm
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          disabled={busy}
        />
      </label>
      {error && <p className="hint warn" role="alert">{error}</p>}
      <p className="row">
        <button type="button" className="button danger" onClick={run} disabled={!ready || busy}>
          {busy ? "Deleting..." : "Delete my account"}
        </button>
        <button type="button" className="button ghost" onClick={() => { setOpen(false); setTyped(""); setError(null); }} disabled={busy}>
          Cancel
        </button>
      </p>
    </div>
  );
}
