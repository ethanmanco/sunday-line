import { describe, expect, it } from "vitest";
import { actionHeadline, FRESH_MS, parseAction, serializeAction, type PendingAction } from "../pendingAction";

const NOW = 1_800_000_000_000;

describe("the tap waiting for sign-in (15.1)", () => {
  const all: PendingAction[] = [
    { kind: "save", road: "0123456789ab", name: "Russ Norris Road" },
    { kind: "join", group: "AbC12_x-9", name: "Sunday Drivers" },
    { kind: "follow", username: "some_driver" },
    { kind: "sunday", area: "32_-94" },
    { kind: "add", what: "headsup" },
    { kind: "worth", road: "0123456789ab", name: "Russ Norris Road", worth: 3 },
  ];

  it("keeps every kind of tap through storage", () => {
    for (const a of all) expect(parseAction(serializeAction(a, NOW), NOW + 1000)).toEqual(a);
  });

  it("drops a tap they gave up on", () => {
    const raw = serializeAction(all[0], NOW);
    expect(parseAction(raw, NOW + FRESH_MS - 1)).not.toBeNull();
    expect(parseAction(raw, NOW + FRESH_MS + 1)).toBeNull();
  });

  it("drops anything that isn't one of ours", () => {
    const wrap = (action: unknown) => JSON.stringify({ at: NOW, action });
    expect(parseAction(null, NOW)).toBeNull();
    expect(parseAction("not json", NOW)).toBeNull();
    expect(parseAction(JSON.stringify({ action: all[0] }), NOW)).toBeNull();
    expect(parseAction(wrap({ kind: "delete", road: "0123456789ab" }), NOW)).toBeNull();
    expect(parseAction(wrap({ kind: "save", road: "../../x", name: "A road" }), NOW)).toBeNull();
    expect(parseAction(wrap({ kind: "save", road: "0123456789ab", name: "" }), NOW)).toBeNull();
    expect(parseAction(wrap({ kind: "follow", username: "Not Allowed!" }), NOW)).toBeNull();
    expect(parseAction(wrap({ kind: "sunday", area: "here" }), NOW)).toBeNull();
    expect(parseAction(wrap({ kind: "add", what: "group" }), NOW)).toBeNull();
    expect(parseAction(wrap({ kind: "worth", road: "0123456789ab", name: "A road", worth: 9 }), NOW)).toBeNull();
    // Only the fields we know come back.
    expect(parseAction(wrap({ kind: "follow", username: "some_driver", extra: "x" }), NOW)).toEqual({ kind: "follow", username: "some_driver" });
  });

  it("says on the sign-in page what the tap was for", () => {
    expect(actionHeadline(null)).toBe("Sign in");
    expect(actionHeadline(all[0])).toBe("Sign in to save Russ Norris Road");
    expect(actionHeadline(all[1])).toBe("Sign in to join Sunday Drivers");
    expect(actionHeadline(all[2])).toBe("Sign in to follow @some_driver");
    expect(actionHeadline(all[4])).toBe("Sign in to post a heads-up");
    for (const a of all) expect(actionHeadline(a)).not.toContain(String.fromCharCode(0x2014));
  });
});
