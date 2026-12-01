import { describe, expect, it } from "vitest";
import { googleUrl, googleWorksHere, readReturn, sha256Hex, type GoogleTry } from "../google";

const SITE = "https://sundayline.app";
const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
const CHROME = "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36";
const t: GoogleTry = { state: "abc", nonce: "n1", at: 1_000_000 };

describe("googleWorksHere", () => {
  it("needs a client ID and a registered address", () => {
    expect(googleWorksHere("id", SITE, SAFARI)).toBe(true);
    expect(googleWorksHere("id", "http://localhost:3210", CHROME)).toBe(true);
    expect(googleWorksHere("", SITE, SAFARI)).toBe(false);
    expect(googleWorksHere("id", "https://sunday-line-git-x.vercel.app", SAFARI)).toBe(false);
  });

  it("stays away from browsers inside other apps", () => {
    for (const extra of ["Instagram 300.0.0", "[FBAN/FBIOS;FBAV/400]", "Twitter for iPhone/10", "musical_ly_34", "Snapchat/13.0", "GSA/300.0"]) {
      expect(googleWorksHere("id", SITE, `${SAFARI} ${extra}`), extra).toBe(false);
    }
    expect(googleWorksHere("id", SITE, CHROME.replace("Pixel 9)", "Pixel 9; wv)"))).toBe(false);
  });
});

describe("googleUrl", () => {
  it("asks for the email only and sends the nonce hashed", async () => {
    const u = new URL(await googleUrl("id.apps.googleusercontent.com", SITE, t));
    expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(u.searchParams)).toEqual({
      client_id: "id.apps.googleusercontent.com",
      redirect_uri: "https://sundayline.app/auth/google",
      response_type: "id_token",
      scope: "openid email",
      state: "abc",
      nonce: await sha256Hex("n1"),
      prompt: "select_account",
    });
  });

  it("hashes to lowercase hex, as Supabase does", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("readReturn", () => {
  const now = t.at + 60_000;
  const failed = { problem: "failed" };

  it("hands over the token and the plain nonce", () => {
    expect(readReturn("#state=abc&id_token=x.y.z&authuser=0", t, now)).toEqual({ token: "x.y.z", nonce: "n1" });
  });

  it("refuses a return this browser didn't ask for, or asked for too long ago", () => {
    expect(readReturn("#state=other&id_token=x", t, now)).toEqual(failed);
    expect(readReturn("#id_token=x", t, now)).toEqual(failed);
    expect(readReturn("#state=abc&id_token=x", null, now)).toEqual(failed);
    expect(readReturn("#state=&id_token=x", { ...t, state: "" }, now)).toEqual(failed);
    expect(readReturn("#state=abc&id_token=x", t, t.at + 16 * 60_000)).toEqual(failed);
    expect(readReturn("#state=abc&id_token=x", t, t.at - 1)).toEqual(failed);
    expect(readReturn("", t, now)).toEqual(failed);
    expect(readReturn("#state=abc", t, now)).toEqual(failed);
  });

  it("knows a change of mind from a failure", () => {
    expect(readReturn("#error=access_denied&state=abc", t, now)).toEqual({ problem: "cancelled" });
    expect(readReturn("#error=invalid_request&state=abc", t, now)).toEqual(failed);
  });
});
