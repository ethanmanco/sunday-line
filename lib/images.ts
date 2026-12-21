// Prepares a photo before upload, in the browser.
//
// Photos are redrawn onto a canvas and saved fresh, which drops every bit of
// metadata, including the GPS spot a phone stores in its photos. GIFs are kept
// as they are so they still move (the GIF format has no place for GPS data).

const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const ACCEPT_ATTR = ACCEPTED.join(",");

export interface Prepared {
  blob: Blob;
  ext: "webp" | "jpg" | "gif";
  kind: "image" | "gif";
  contentType: string;
}

/** Part of the picture to keep, in the picture's own pixels (after rotation). */
export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

interface Options {
  /** Box the picture must fit in, in pixels. */
  width: number;
  height: number;
  /** Crop to exactly width x height (avatars, banners) instead of fitting inside. */
  crop?: boolean;
  /** An exact area chosen in the cropper; overrides the automatic middle crop. */
  rect?: CropRect;
  maxBytes: number;
  allowGif?: boolean;
}

export class ImageError extends Error {}

/** A GIF starts with "GIF87a" or "GIF89a". */
export function isGif(head: Uint8Array): boolean {
  const s = String.fromCharCode(...head.slice(0, 6));
  return s === "GIF87a" || s === "GIF89a";
}

/**
 * A GIF with only what draws it: the header, color tables, frames, frame
 * timing, and the looping block. Comment blocks, XMP, color profiles and any
 * other app blocks, and anything after the end marker, are left out. Null
 * when the file isn't a well-formed GIF.
 */
export function cleanGif(b: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (b.length < 13 || !isGif(b)) return null;
  const out: Uint8Array[] = [];
  const tableSize = (flags: number) => (flags & 0x80 ? 3 * (1 << ((flags & 0x07) + 1)) : 0);
  // Sub-blocks: a length byte, that many bytes, until a zero length. Returns the index after the end.
  const skipBlocks = (i: number): number => {
    while (i < b.length) {
      const n = b[i];
      i += 1 + n;
      if (n === 0) return i;
    }
    return -1;
  };
  let i = 13 + tableSize(b[10]);
  if (i > b.length) return null;
  out.push(b.subarray(0, i));
  while (i < b.length) {
    const kind = b[i];
    if (kind === 0x3b) {
      out.push(Uint8Array.of(0x3b));
      break;
    }
    if (kind === 0x2c) {
      // A frame: 10-byte descriptor, its own colors, the code size byte, the data.
      if (i + 10 > b.length) return null;
      const start = i;
      i += 10 + tableSize(b[i + 9]) + 1;
      i = i <= b.length ? skipBlocks(i) : -1;
      if (i < 0) return null;
      out.push(b.subarray(start, i));
    } else if (kind === 0x21) {
      if (i + 2 > b.length) return null;
      const label = b[i + 1];
      const start = i;
      const end = skipBlocks(i + 2);
      if (end < 0) return null;
      // Frame timing and plain text draw; an app block only if it's the looping one.
      const app = label === 0xff ? String.fromCharCode(...b.subarray(i + 3, Math.min(i + 14, b.length))) : "";
      if (label === 0xf9 || label === 0x01 || app === "NETSCAPE2.0" || app === "ANIMEXTS1.0") out.push(b.subarray(start, end));
      i = end;
    } else {
      return null;
    }
  }
  if (out[out.length - 1]?.[0] !== 0x3b || out.length === 1) {
    // No end marker (some encoders leave it off): add one, if there's a frame.
    if (!out.some((p) => p[0] === 0x2c)) return null;
    if (out[out.length - 1][0] !== 0x3b) out.push(Uint8Array.of(0x3b));
  }
  const total = out.reduce((n, p) => n + p.length, 0);
  const res = new Uint8Array(total);
  let at = 0;
  for (const p of out) {
    res.set(p, at);
    at += p.length;
  }
  return res;
}

export async function prepareImage(file: File, o: Options): Promise<Prepared> {
  if (!ACCEPTED.includes(file.type)) throw new ImageError("Use a JPEG, PNG, WebP, or GIF.");
  const mb = Math.round(o.maxBytes / 1048576);
  if (file.type === "image/gif") {
    if (!o.allowGif) throw new ImageError("GIFs work in the gallery. Use a photo here.");
    if (file.size > o.maxBytes) throw new ImageError(`That GIF is over ${mb} MB.`);
    // GIFs are kept as they are (to keep them moving), so make sure it really is
    // one: a renamed file could carry anything, like a photo's location (plan 19).
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isGif(bytes)) throw new ImageError("That file isn't really a GIF.");
    // Its frames are kept, but hidden text (comments, XMP and other app blocks) is dropped (plan 45).
    const clean = cleanGif(bytes);
    if (!clean) throw new ImageError("That GIF couldn't be read. Try another.");
    return { blob: new Blob([clean], { type: "image/gif" }), ext: "gif", kind: "gif", contentType: "image/gif" };
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ImageError("Couldn't read that picture. Try another one.");
  }

  const sw = bitmap.width;
  const sh = bitmap.height;
  let sx = 0, sy = 0, cw = sw, ch = sh, dw: number, dh: number;
  if (o.rect) {
    sx = Math.max(0, Math.round(o.rect.sx));
    sy = Math.max(0, Math.round(o.rect.sy));
    cw = Math.min(sw - sx, Math.round(o.rect.sw));
    ch = Math.min(sh - sy, Math.round(o.rect.sh));
    const scale = Math.min(1, o.width / cw);
    dw = Math.round(cw * scale);
    dh = Math.round(ch * scale);
  } else if (o.crop) {
    // Cover: crop the middle to the target shape.
    const target = o.width / o.height;
    if (sw / sh > target) {
      cw = Math.round(sh * target);
      sx = Math.round((sw - cw) / 2);
    } else {
      ch = Math.round(sw / target);
      sy = Math.round((sh - ch) / 2);
    }
    const scale = Math.min(1, o.width / cw);
    dw = Math.round(cw * scale);
    dh = Math.round(ch * scale);
  } else {
    const scale = Math.min(1, o.width / sw, o.height / sh);
    dw = Math.round(sw * scale);
    dh = Math.round(sh * scale);
  }

  const canvas = document.createElement("canvas");
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImageError("Couldn't process that picture.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, sx, sy, cw, ch, 0, 0, dw, dh);
  bitmap.close();

  for (const quality of [0.86, 0.78, 0.68, 0.58]) {
    const blob = await toBlob(canvas, "image/webp", quality);
    // Older Safari can't write WebP and silently returns PNG; use JPEG there.
    const out = blob && blob.type === "image/webp" ? blob : await toBlob(canvas, "image/jpeg", quality);
    if (!out) break;
    if (out.size <= o.maxBytes) {
      const webp = out.type === "image/webp";
      return { blob: out, ext: webp ? "webp" : "jpg", kind: "image", contentType: out.type };
    }
  }
  throw new ImageError(`That picture is too large even after shrinking. Try one under ${mb} MB.`);
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Small copy of a gallery photo for the grid (11.94). About 3x a phone grid
 * square, so it stays sharp on high-density screens.
 */
export const THUMB = { width: 480, height: 480, maxBytes: 1048576 };

/** Where a photo's small copy lives: beside it, named thumb-<its name>. Same folder, same privacy. */
export function thumbPath(path: string): string {
  const i = path.lastIndexOf("/");
  return `${path.slice(0, i + 1)}thumb-${path.slice(i + 1)}`;
}

/** Uploaded paths are never reused, so browsers may keep them for a week. */
export const IMMUTABLE_CACHE = "604800";

/** A random file name inside the person's own folder. */
export function newPath(userId: string, prefix: string, ext: string): string {
  return `${userId}/${prefix}-${crypto.randomUUID()}.${ext}`;
}

export const AVATAR = { width: 512, height: 512, crop: true, maxBytes: 5 * 1048576 };
export const BANNER = { width: 1500, height: 600, crop: true, maxBytes: 5 * 1048576 };
export const BANNER_ASPECT = 5 / 2;
export const VEHICLE_PHOTO = { width: 1600, height: 1200, maxBytes: 8 * 1048576 };
/** Road photos (13.13): public, so kept modest. */
export const ROAD_PHOTO = { width: 1600, height: 1600, maxBytes: 5 * 1048576 };
export const GALLERY = { width: 2048, height: 2048, maxBytes: 8 * 1048576, allowGif: true };
