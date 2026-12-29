"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "./AuthProvider";
import { openPhotos } from "./PhotoViewer";
import { IMMUTABLE_CACHE, ImageError, prepareImage, ROAD_PHOTO } from "@/lib/images";
import { dbSays } from "@/lib/dbErrors";
import { getSupabase, rememberReturn, roadPhotoUrl } from "@/lib/supabase";
import { ask } from "@/lib/ask";

interface RoadPhoto {
  id: string;
  path: string;
  caption: string | null;
  created_at: string;
  mine: boolean;
  username: string | null;
  display_name: string | null;
}

const MAX_MINE = 6;

/**
 * Members' photos of a road (13.13), newest first. Each photo is redrawn on
 * the phone before upload, so the spot it was taken never leaves it. The
 * photographer is named only to people who can see their profile.
 */
export default function RoadPhotos({ roadId, roadName, path }: { roadId: string; roadName: string; path: string }) {
  const { user, profile } = useAuth();
  const [photos, setPhotos] = useState<RoadPhoto[] | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return setPhotos([]);
    const { data } = await sb.rpc("road_photos", { p_road: roadId, p_limit: 24 });
    setPhotos((data as RoadPhoto[] | null) ?? []);
  }, [roadId]);

  useEffect(() => {
    setPhotos(null);
    setError(null);
    load();
  }, [load, user?.id]);

  const mine = photos?.filter((p) => p.mine).length ?? 0;
  const gallery = (photos ?? []).map((p) => ({
    src: roadPhotoUrl(p.path),
    alt: p.caption ?? `Photo of ${roadName}`,
    caption: [p.caption, p.username ? `Photo by @${p.username}` : "Photo by a member"].filter(Boolean).join(" · "),
  }));

  async function add(files: File[]) {
    const sb = getSupabase();
    if (!sb || !user) return;
    const room = MAX_MINE - mine;
    const list = files.slice(0, room);
    setError(files.length > room ? `Only ${room} more fit (${MAX_MINE} of yours per road).` : null);
    for (const [i, f] of list.entries()) {
      setBusy(`Uploading ${i + 1} of ${list.length}...`);
      try {
        const img = await prepareImage(f, ROAD_PHOTO);
        // One shared folder and a random name: a photo's address is public, so it must not name the photographer (13.15).
        const path = `road/${crypto.randomUUID()}.${img.ext}`;
        const up = await sb.storage.from("road-photos").upload(path, img.blob, { contentType: img.contentType, cacheControl: IMMUTABLE_CACHE });
        if (up.error) throw new ImageError("Couldn't upload. Try again.");
        const { error: e } = await sb.from("road_photos").insert({ road_id: roadId, path, caption: caption.trim() || null });
        if (e) {
          await sb.storage.from("road-photos").remove([path]);
          throw new ImageError(dbSays(e, "limit") ? e.message.replace(/^Limit: /, "That's the limit: ") : "Couldn't save. Try again.");
        }
      } catch (err) {
        setError(`${f.name}: ${err instanceof ImageError ? err.message : "Couldn't upload."}`);
        break;
      }
    }
    setBusy(null);
    setCaption("");
    load();
  }

  async function remove(p: RoadPhoto) {
    const sb = getSupabase();
    if (!sb || !(await ask("Remove your photo from this road?", "Remove", { danger: true }))) return;
    await sb.from("road_photos").delete().eq("id", p.id);
    await sb.storage.from("road-photos").remove([p.path]);
    load();
  }

  if (!photos) return null;
  if (!photos.length && !(user && profile)) return null;

  return (
    <section className="road-photos" aria-labelledby="road-photos-title">
      <h2 id="road-photos-title">Photos{photos.length ? ` (${photos.length})` : ""}</h2>
      {photos.length > 0 && (
        <ul className="road-photo-strip">
          {photos.map((p, i) => (
            <li key={p.id}>
              <button type="button" className="road-photo" onClick={() => openPhotos(gallery, i)} aria-label={`Open ${gallery[i].alt}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={gallery[i].src} alt="" loading="lazy" />
              </button>
              {p.mine && (
                <button type="button" className="link danger" onClick={() => remove(p)}>Remove</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {user && profile ? (
        mine < MAX_MINE && (
          <div className="road-photo-add">
            <input maxLength={140} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Caption (optional)" aria-label="Caption for your photos" />
            <button type="button" className="button ghost" disabled={!!busy} onClick={() => input.current?.click()}>
              {busy ?? "Add photos"}
            </button>
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (files.length) add(files);
            }} />
          </div>
        )
      ) : (
        <p className="fine">
          <Link href="/signin" onClick={() => rememberReturn(path)}>Sign in</Link> to add your photos.
        </p>
      )}
      {user && profile && <p className="fine">The spot a photo was taken is removed before upload. Only take photos when you&apos;re stopped somewhere safe.</p>}
      {error && <p className="hint warn" role="alert">{error}</p>}
    </section>
  );
}
