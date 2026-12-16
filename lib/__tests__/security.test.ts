import { describe, expect, it } from "vitest";
import { isGif } from "../images";
import { samePlace } from "../supabase";

const SITE = "https://sundayline.app";

describe("where sign-in returns to (plan 19)", () => {
  it("keeps paths on this site", () => {
    expect(samePlace("/road/0123456789ab", SITE)).toBe("/road/0123456789ab");
    expect(samePlace("/g/AbC12?tab=chat#x", SITE)).toBe("/g/AbC12?tab=chat#x");
  });
  it("never sends anyone to another site", () => {
    for (const bad of ["//evil.test", "/\\evil.test", "/\\/evil.test", "https://evil.test", "evil.test", "", "javascript:alert(1)"]) {
      expect(samePlace(bad, SITE), bad).toBeNull();
    }
  });
});

describe("GIFs are kept as they are only if they really are GIFs (plan 19)", () => {
  const bytes = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
  it("knows a GIF", () => {
    expect(isGif(bytes("GIF89a"))).toBe(true);
    expect(isGif(bytes("GIF87a"))).toBe(true);
  });
  it("turns away a photo renamed .gif", () => {
    expect(isGif(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 0]))).toBe(false);
    expect(isGif(bytes("GIF8"))).toBe(false);
  });
});
