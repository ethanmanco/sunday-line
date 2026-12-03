import { describe, expect, it } from "vitest";
import { can } from "../groups";

describe("can", () => {
  it("lets organizers do everything", () => {
    expect(can({ role: "organizer", permissions: [] }, "events")).toBe(true);
  });
  it("lets moderators do only what they were given", () => {
    const mod = { role: "moderator" as const, permissions: ["spots" as const] };
    expect(can(mod, "spots")).toBe(true);
    expect(can(mod, "events")).toBe(false);
  });
  it("never lets members or non-members", () => {
    expect(can({ role: "member", permissions: ["events"] }, "events")).toBe(false);
    expect(can(null, "events")).toBe(false);
  });
});
