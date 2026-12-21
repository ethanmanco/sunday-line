import { describe, expect, it } from "vitest";
import { cleanGif } from "../images";

const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const text = (b: Uint8Array) => String.fromCharCode(...b);

// A 1x1 GIF with a loop block, a comment, an XMP block, one frame, and bytes after the end.
function sample(): Uint8Array {
  return Uint8Array.from([
    ...ascii("GIF89a"), 1, 0, 1, 0, 0x80, 0, 0, // screen: 1x1, 2-color table
    0, 0, 0, 255, 255, 255, // color table
    0x21, 0xff, 11, ...ascii("NETSCAPE2.0"), 3, 1, 0, 0, 0, // loop forever
    0x21, 0xfe, 9, ...ascii("Lat 30.12"), 0, // comment
    0x21, 0xff, 11, ...ascii("XMP DataXMP"), 6, ...ascii("<gps/>"), 0, // XMP
    0x21, 0xf9, 4, 0, 10, 0, 0, 0, // frame timing
    0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, // frame descriptor
    2, 2, 0x4c, 0x01, 0, // code size, data
    0x3b, // end
    ...ascii("trailing secret"),
  ]);
}

describe("cleanGif", () => {
  it("keeps the frames and the loop, drops hidden text", () => {
    const out = cleanGif(sample())!;
    expect(out).not.toBeNull();
    const s = text(out);
    expect(s.startsWith("GIF89a")).toBe(true);
    expect(s).toContain("NETSCAPE2.0");
    expect(s).not.toContain("Lat 30.12");
    expect(s).not.toContain("XMP");
    expect(s).not.toContain("gps");
    expect(s).not.toContain("secret");
    expect(out[out.length - 1]).toBe(0x3b);
    // Header + table (19) + loop (19) + timing (8) + frame (15) + end (1).
    expect(out.length).toBe(62);
  });

  it("is unchanged when there's nothing to drop", () => {
    const once = cleanGif(sample())!;
    expect(Array.from(cleanGif(once)!)).toEqual(Array.from(once));
  });

  it("refuses files that aren't well-formed GIFs", () => {
    expect(cleanGif(Uint8Array.from(ascii("GIF89a")))).toBeNull();
    expect(cleanGif(Uint8Array.from([...ascii("PNG89a"), 1, 0, 1, 0, 0, 0, 0]))).toBeNull();
    // Cut off in the middle of a frame.
    expect(cleanGif(sample().subarray(0, 60))).toBeNull();
  });
});
