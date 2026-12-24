import { expect, it, vi } from "vitest";

vi.mock("../roadNicks.json", () => ({ default: { title: { a: "Arkansas Dragon", c: "Rim Drive" }, part: { b: "Twisted Sisters" } } }));
import { fullTitle, roadHeading } from "../nicknames";

const road = (id: string, name: string, ref: string | null) => ({ id, name, ref, near: "Bass" });

it("heads a road's page with its nickname and keeps what the signs say", () => {
  expect(roadHeading(road("a", "AR 123", "AR 123"))).toEqual({ title: "Arkansas Dragon", also: "AR 123" });
  expect(roadHeading(road("c", "County Road 9", null))).toEqual({ title: "Rim Drive", also: "County Road 9" });
  expect(fullTitle(road("a", "AR 123", "AR 123"))).toBe("Arkansas Dragon (AR 123) near Bass");
});

it("a name for several roads goes beside the place, not in the title", () => {
  expect(roadHeading(road("b", "Ranch Road 337", "RM 337"))).toEqual({ title: "Ranch Road 337", also: "Twisted Sisters" });
  expect(roadHeading(road("x", "Oak Road", null))).toEqual({ title: "Oak Road", also: null });
  expect(fullTitle(road("b", "Ranch Road 337", "RM 337"))).toBe("Ranch Road 337 near Bass");
});
