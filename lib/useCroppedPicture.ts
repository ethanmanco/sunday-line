"use client";

import { useState } from "react";
import { AVATAR, BANNER, IMMUTABLE_CACHE, ImageError, prepareImage, type CropRect } from "./images";
import { getSupabase, type CropBox } from "./supabase";

export type Which = "avatar" | "banner";

export interface Cropping {
  which: Which;
  source: Blob;
  ext: "webp" | "jpg" | "gif";
  initial: CropBox | null;
  /** A new upload (keep its original too) rather than a new crop of the old one. */
  fresh: boolean;
}

/** The picture columns profiles and groups share. */
export interface PictureColumns {
  avatar_path: string | null;
  avatar_source_path: string | null;
  avatar_crop: CropBox | null;
  banner_path: string | null;
  banner_source_path: string | null;
  banner_crop: CropBox | null;
}

type Crop = { sx: number; sy: number; sw: number; sh: number };

/** What gets saved: the picture columns (plus any `avatarResets` columns). */
export type PictureRow = {
  avatar_path?: string | null;
  avatar_source_path?: string | null;
  avatar_crop?: Crop | null;
  banner_path?: string | null;
  banner_source_path?: string | null;
  banner_crop?: Crop | null;
};

/** The kept original: resized and stripped, big enough to re-crop well. */
const SOURCE = { width: 2048, height: 2048, maxBytes: 8 * 1048576 };

/**
 * Choosing, cropping, saving and removing a picture and banner (profiles and
 * groups, 13.20). The cropped picture goes to `imageBucket`; the original, kept
 * for re-cropping, to `sourceBucket`.
 */
export function useCroppedPicture<Extra extends object = Record<never, never>>(o: {
  current: PictureColumns;
  imageBucket: string;
  sourceBucket: string;
  /** A new, never reused file path. */
  pathFor: (prefix: string, ext: string) => string;
  /** Saves picture columns to the row. */
  save: (row: PictureRow & Partial<Extra>) => PromiseLike<{ error: unknown }>;
  /** Extra columns to clear whenever the avatar changes (the profile's preset). */
  avatarResets?: Extra;
  /** What to say when someone picks a GIF. */
  gifNote?: string;
  onSaved: () => unknown;
}) {
  const [busy, setBusy] = useState<Which | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cropping, setCropping] = useState<Cropping | null>(null);
  const cur = o.current;
  // The spread of avatarResets is the only place Extra's columns come from; TypeScript can't follow that.
  const withExtra = (row: PictureRow) => row as PictureRow & Partial<Extra>;

  async function remove(bucket: string, path: string | null | undefined) {
    if (path) await getSupabase()?.storage.from(bucket).remove([path]);
  }
  /** Deletes the files the row used to point at (call only after it stops pointing at them). */
  async function removeOld(which: Which, sourceToo: boolean) {
    await remove(o.imageBucket, which === "avatar" ? cur.avatar_path : cur.banner_path);
    if (sourceToo) await remove(o.sourceBucket, which === "avatar" ? cur.avatar_source_path : cur.banner_source_path);
  }

  // New picture: shrink it and strip its hidden details first, then crop.
  async function choose(which: Which, file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError(file.type === "image/gif" && o.gifNote ? o.gifNote : "Use a JPEG, PNG, or WebP photo.");
      return;
    }
    setBusy(which);
    try {
      const src = await prepareImage(file, SOURCE);
      setCropping({ which, source: src.blob, ext: src.ext, initial: null, fresh: true });
    } catch (e) {
      setError(e instanceof ImageError ? e.message : "Couldn't read that picture.");
    } finally {
      setBusy(null);
    }
  }

  // Change the crop of the picture already uploaded.
  async function adjust(which: Which) {
    const sb = getSupabase();
    const path = which === "avatar" ? cur.avatar_source_path : cur.banner_source_path;
    if (!sb || !path) return;
    setBusy(which);
    setError(null);
    const { data, error } = await sb.storage.from(o.sourceBucket).download(path);
    setBusy(null);
    if (error || !data) {
      setError("Couldn't open the original picture. Upload it again to crop it.");
      return;
    }
    setCropping({
      which,
      source: data,
      ext: path.endsWith(".jpg") ? "jpg" : "webp",
      initial: which === "avatar" ? cur.avatar_crop : cur.banner_crop,
      fresh: false,
    });
  }

  async function finish(c: Cropping, rect: CropRect) {
    const sb = getSupabase();
    if (!sb) return;
    setBusy(c.which);
    setError(null);
    const made: { image?: string; source?: string } = {};
    try {
      const type = c.source.type || (c.ext === "jpg" ? "image/jpeg" : "image/webp");
      const sourceFile = new File([c.source], `source.${c.ext}`, { type });
      const img = await prepareImage(sourceFile, { ...(c.which === "avatar" ? AVATAR : BANNER), rect });
      made.image = o.pathFor(c.which, img.ext);
      const up = await sb.storage.from(o.imageBucket).upload(made.image, img.blob, { contentType: img.contentType, cacheControl: IMMUTABLE_CACHE });
      if (up.error) throw new ImageError("Couldn't upload. Try again.");
      if (c.fresh) {
        made.source = o.pathFor(`source-${c.which}`, c.ext);
        const upSrc = await sb.storage.from(o.sourceBucket).upload(made.source, c.source, { contentType: type });
        if (upSrc.error) throw new ImageError("Couldn't upload. Try again.");
      }
      const crop = { sx: rect.sx, sy: rect.sy, sw: rect.sw, sh: rect.sh };
      const row: PictureRow = c.which === "avatar"
        ? { avatar_path: made.image, avatar_crop: crop, ...o.avatarResets, ...(c.fresh ? { avatar_source_path: made.source } : {}) }
        : { banner_path: made.image, banner_crop: crop, ...(c.fresh ? { banner_source_path: made.source } : {}) };
      const { error } = await o.save(withExtra(row));
      if (error) throw new ImageError("Couldn't save. Try again.");
      await removeOld(c.which, c.fresh);
      await o.onSaved();
    } catch (e) {
      await remove(o.imageBucket, made.image);
      await remove(o.sourceBucket, made.source);
      setError(e instanceof ImageError ? e.message : "Couldn't upload. Try again.");
    } finally {
      setBusy(null);
    }
  }

  /** Saves `row` in place of the picture, then deletes the old files. Removing, or the profile's preset. */
  async function replace(which: Which, row: PictureRow & Partial<Extra>, fail = "Couldn't remove it. Try again."): Promise<boolean> {
    setBusy(which);
    setError(null);
    try {
      const { error } = await o.save(row);
      // The files go only once the row stops pointing at them, or it would show a broken picture.
      if (error) {
        setError(fail);
        return false;
      }
      await removeOld(which, true);
      await o.onSaved();
      return true;
    } finally {
      setBusy(null);
    }
  }

  const clear = (which: Which) => replace(which, withExtra(which === "avatar"
    ? { avatar_path: null, avatar_source_path: null, avatar_crop: null, ...o.avatarResets }
    : { banner_path: null, banner_source_path: null, banner_crop: null }));

  return { busy, error, cropping, setCropping, choose, adjust, finish, clear, replace };
}
