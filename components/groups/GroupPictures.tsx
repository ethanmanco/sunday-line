"use client";

import { useRef } from "react";
import Cropper from "@/components/me/Cropper";
import { BANNER_ASPECT } from "@/lib/images";
import { getSupabase, type Group } from "@/lib/supabase";
import { useCroppedPicture } from "@/lib/useCroppedPicture";

const BUCKET = "group-images";

/** Organizer only: the group's picture and banner, cropped like a profile's. */
export default function GroupPictures({ group, urls, onChanged }: {
  group: Group;
  urls: Record<string, string>;
  onChanged: () => void;
}) {
  const avatarInput = useRef<HTMLInputElement>(null);
  const bannerInput = useRef<HTMLInputElement>(null);
  const sb = getSupabase()!;
  const { busy, error, cropping, setCropping, choose, adjust, finish, clear } = useCroppedPicture({
    current: group,
    imageBucket: BUCKET,
    sourceBucket: BUCKET,
    pathFor: (prefix, ext) => `${group.id}/${prefix}-${crypto.randomUUID()}.${ext}`,
    save: (row) => sb.from("groups").update(row).eq("id", group.id),
    onSaved: onChanged,
  });

  const banner = group.banner_path ? urls[group.banner_path] : null;
  const avatar = group.avatar_path ? urls[group.avatar_path] : null;
  return (
    <div className="pictures">
      <div className="banner small" style={banner ? { backgroundImage: `url("${banner}")` } : undefined} />
      <div className="row">
        <button type="button" className="button ghost" disabled={!!busy} onClick={() => bannerInput.current?.click()}>
          {busy === "banner" ? "Working..." : banner ? "Change banner" : "Add a banner"}
        </button>
        {group.banner_source_path && <button type="button" className="button ghost" disabled={!!busy} onClick={() => adjust("banner")}>Adjust crop</button>}
        {banner && <button type="button" className="link" disabled={!!busy} onClick={() => clear("banner")}>Remove</button>}
      </div>
      <div className="avatar-row">
        {avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatar} alt="" className="group-avatar" width={72} height={72} />
        ) : (
          <span className="group-mark big" aria-hidden="true">{group.name.trim()[0]?.toUpperCase()}</span>
        )}
        <div className="row">
          <button type="button" className="button ghost" disabled={!!busy} onClick={() => avatarInput.current?.click()}>
            {busy === "avatar" ? "Working..." : avatar ? "Change picture" : "Add a group picture"}
          </button>
          {group.avatar_source_path && <button type="button" className="button ghost" disabled={!!busy} onClick={() => adjust("avatar")}>Adjust crop</button>}
          {avatar && <button type="button" className="link" disabled={!!busy} onClick={() => clear("avatar")}>Remove</button>}
        </div>
      </div>
      {error && <p className="hint warn" role="alert">{error}</p>}
      <input ref={avatarInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { choose("avatar", e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={bannerInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { choose("banner", e.target.files?.[0]); e.target.value = ""; }} />
      {cropping && (
        <Cropper
          file={cropping.source}
          aspect={cropping.which === "avatar" ? 1 : BANNER_ASPECT}
          initial={cropping.initial}
          title={cropping.which === "avatar" ? "Crop the group picture" : "Crop the group banner"}
          onCancel={() => setCropping(null)}
          onDone={(rect) => { const c = cropping; setCropping(null); finish(c, rect); }}
        />
      )}
    </div>
  );
}
